import { HEARTBEAT_TIMEOUT_MS } from "@open-space/shared/domain";
import type { InboundBridgeMessage, OutboundBridgeMessage } from "../domain/bridge-message";
import { computeBackoff } from "../domain/backoff";
import { beginUpdate } from "../domain/bridge-update";
import { MIN_BRIDGE_VERSION } from "../domain/bridge-version-policy";
import type { BridgeCommand } from "../domain/commands";
import { isCommandAllowedAt } from "../domain/command-policy";
import {
  INITIAL_BRIDGE_STATE,
  OPEN_TIMEOUT_MS,
  applyClose,
  applySignal,
  applyAttemptTimeout,
  canRequestUpdate,
  markDisconnected,
  startConnecting,
  type BridgeState,
} from "../domain/connection-state";
import type { PairingInput } from "../domain/pairing";
import type { ConnectionSignal } from "../domain/signals";
import type { BridgeChannel, ChannelSignal } from "./bridge-channel";
import type { BridgeTransport, Clock, Random, Scheduler, TransportHandle } from "./ports";

export interface BridgeConnectionDeps {
  transport: BridgeTransport;
  scheduler: Scheduler;
  clock: Clock;
  random: Random;
  /** Version minimale de l'assistant acceptée (défaut : celle du code, `MIN_BRIDGE_VERSION`). */
  minBridgeVersion?: string;
}

/** Options d'ouverture. */
export interface StartOptions {
  /** Appelé une fois, avec le token émis par le bridge à la suite d'un appairage par code. */
  onTokenIssued?: (token: string) => void;
}

/** Connexion en cours d'ouverture ou ouverte ; `handle` n'existe qu'après le retour de `open()`. */
interface Session {
  handle: TransportHandle | null;
  opened: boolean;
}

type Listener = (state: BridgeState) => void;
type ChannelListener = (signal: ChannelSignal) => void;

/**
 * Session de connexion au bridge : ouverture, authentification, chien de garde, reconnexion avec
 * backoff. Les règles (transitions, refus fatal, délais) sont dans le domaine ; ici l'orchestration.
 */
export class BridgeConnection {
  private current: BridgeState = INITIAL_BRIDGE_STATE;
  private session: Session | null = null;
  private cancelReconnect: (() => void) | null = null;
  private cancelWatchdog: (() => void) | null = null;
  private url = "";
  /** Ce avec quoi on s'authentifie : un token, ou un code jusqu'à ce que le bridge émette le token. */
  private credential: PairingInput = { kind: "token", token: "" };
  /** Le code a été envoyé : il est à usage unique, on ne le renvoie pas. */
  private codeSent = false;
  private onTokenIssued: ((token: string) => void) | null = null;
  private active = false;
  private readonly listeners = new Set<Listener>();
  private readonly channelListeners = new Set<ChannelListener>();
  /** Dernier `bridge.snapshot` de la session courante, rejoué aux abonnés tardifs du canal. */
  private lastSnapshot: InboundBridgeMessage | null = null;

  /**
   * Canal offert aux autres contextes : messages de la session authentifiée courante (à l'état
   * « connected » seulement), `unlinked` à la perte de cette session, dépôt de commandes.
   */
  readonly channel: BridgeChannel = {
    subscribe: (listener) => {
      this.channelListeners.add(listener);
      // Abonné tardif (instance recréée après la connexion) : il reçoit le dernier snapshot.
      if (this.lastSnapshot && this.current.status === "connected") {
        listener({ type: "message", message: this.lastSnapshot, replayed: true });
      }
      return () => {
        this.channelListeners.delete(listener);
      };
    },
    post: (message) => this.post(message),
  };

  constructor(private readonly deps: BridgeConnectionDeps) {}

  get state(): BridgeState {
    return this.current;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Adresse réellement utilisée par la connexion active ou en cours ; `null` sans connexion (inactif). */
  get activeUrl(): string | null {
    return this.active ? this.url : null;
  }

  /**
   * Ouvre la connexion (en remplaçant la précédente) ; repart d'un état neuf. Une chaîne est un
   * token. Avec un code, `Pair` n'est envoyé qu'une fois : à la réception du token, les
   * reconnexions passent par `Authenticate`.
   */
  start(url: string, credential: string | PairingInput, options: StartOptions = {}): void {
    this.url = url;
    this.credential =
      typeof credential === "string" ? { kind: "token", token: credential } : credential;
    this.codeSent = false;
    this.onTokenIssued = options.onTokenIssued ?? null;
    this.active = true;
    this.clearTimers();
    this.release(undefined);
    if (this.current.status === "connected") this.signalChannel({ type: "unlinked" });
    this.current = INITIAL_BRIDGE_STATE;
    this.open();
  }

  /**
   * Rouvre la connexion avec le même identifiant à une autre adresse (repart d'un état neuf). Un
   * code déjà envoyé sans token en retour est peut-être consommé : il n'est pas renvoyé, la
   * liaison est interrompue (aucun token enregistré avec lequel se reconnecter).
   */
  retarget(url: string): void {
    if (this.credential.kind === "code" && this.codeSent) {
      this.url = url;
      this.clearTimers();
      this.release(undefined);
      this.emit(this.pairingInterrupted(markDisconnected(this.current)));
      return;
    }
    this.start(url, this.credential, { onTokenIssued: this.onTokenIssued ?? undefined });
  }

  /** Ferme définitivement la connexion (pas de reconnexion) et revient à l'état inactif. */
  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.clearTimers();
    this.release(1000);
    this.emit(INITIAL_BRIDGE_STATE);
  }

  /**
   * Envoie une commande ; `false` si la session n'est pas authentifiée. Sous « mise à jour
   * requise » (session de maintenance), seule `bridge.update` passe, et seulement si le protocole
   * négocié la connaît.
   */
  send(command: BridgeCommand): boolean {
    const handle = this.session?.handle;
    if (!handle || !this.mayTransmit(command)) return false;
    handle.send(command);
    return true;
  }

  private mayTransmit(command: BridgeCommand): boolean {
    switch (this.current.status) {
      case "connected":
        // Commandes récentes (v16…) : seulement si la version négociée les connaît.
        return (
          command.type !== "Forward" ||
          isCommandAllowedAt(command.message.type, this.current.negotiatedProtocolVersion)
        );
      case "update_required":
        return (
          canRequestUpdate(this.current) &&
          command.type === "Forward" &&
          command.message.type === "bridge.update"
        );
      default:
        return false;
    }
  }

  /**
   * Demande la mise à jour de l'assistant (`bridge.update`) ; `false` si elle n'est pas permise.
   * La réponse (`bridge.update_status`) alimente `state.update`.
   */
  requestUpdate(requestId: string, force: boolean): boolean {
    if (!canRequestUpdate(this.current)) return false;
    const sent = this.send({
      type: "Forward",
      message: { type: "bridge.update", requestId, force },
    });
    if (sent) this.emit({ ...this.current, update: beginUpdate(requestId) });
    return sent;
  }

  /** Dépose un message sur la session authentifiée ; `app.hello` et `app.pair` restent réservés à la connexion. */
  private post(message: OutboundBridgeMessage): boolean {
    if (message.type === "app.hello" || message.type === "app.pair") return false;
    return this.send({ type: "Forward", message });
  }

  private signalChannel(signal: ChannelSignal): void {
    if (signal.type === "unlinked") this.lastSnapshot = null;
    else if (signal.message.type === "bridge.snapshot") this.lastSnapshot = signal.message;
    for (const listener of [...this.channelListeners]) listener(signal);
  }

  private emit(next: BridgeState): void {
    const wasConnected = this.current.status === "connected";
    this.current = next;
    for (const listener of [...this.listeners]) listener(next);
    if (wasConnected && next.status !== "connected") this.signalChannel({ type: "unlinked" });
  }

  private open(): void {
    this.cancelReconnect = null;
    this.emit(startConnecting(this.current));
    // La session est enregistrée avant l'ouverture : les callbacks délivrés pendant `open()` sont
    // pris en compte (ceux d'une ancienne connexion, remplacée ou fermée, sont ignorés).
    const session: Session = { handle: null, opened: false };
    this.session = session;
    const isCurrent = () => this.session === session;
    // Tentative qui ne s'ouvre ni ne se ferme : abandonnée au bout de OPEN_TIMEOUT_MS. L'ouverture
    // effective (authentification) remplace ce délai par le chien de garde.
    this.armTimeout(OPEN_TIMEOUT_MS);
    let handle: TransportHandle;
    try {
      handle = this.deps.transport.open(this.url, {
        onOpen: () => {
          if (!isCurrent()) return;
          session.opened = true;
          // Ouverture signalée avant le retour de `open()` : l'envoi attend le handle.
          if (session.handle) this.authenticate(session.handle);
        },
        onActivity: () => {
          if (isCurrent()) this.armWatchdog();
        },
        onSignal: (signal) => {
          if (isCurrent()) this.onSignal(signal);
        },
        onMessage: (message) => {
          if (isCurrent() && this.current.status === "connected") {
            this.signalChannel({ type: "message", message });
          }
        },
        onClose: (code) => {
          if (isCurrent()) this.onClosed(code);
        },
      });
    } catch {
      if (isCurrent()) {
        this.session = null;
        this.clearWatchdog();
        this.scheduleReconnect(markDisconnected(this.current));
      }
      return;
    }
    if (!isCurrent()) {
      // Fermée (ou remplacée) pendant `open()` : on referme le handle tardif.
      try {
        handle.close(undefined);
      } catch {
        // déjà fermée
      }
      return;
    }
    session.handle = handle;
    if (session.opened) this.authenticate(handle);
  }

  private authenticate(handle: TransportHandle): void {
    this.armWatchdog();
    if (this.credential.kind === "code") {
      this.codeSent = true;
      handle.send({ type: "Pair", code: this.credential.code });
    } else {
      handle.send({ type: "Authenticate", token: this.credential.token });
    }
  }

  private onSignal(signal: ConnectionSignal): void {
    if (signal.type === "paired") {
      // Seule une connexion qui a envoyé un code attend un token ; sinon le message est ignoré.
      if (this.credential.kind === "code") {
        this.credential = { kind: "token", token: signal.token };
        this.onTokenIssued?.(signal.token);
      }
      return;
    }
    const next = applySignal(
      this.current,
      signal,
      this.deps.clock.now(),
      this.deps.minBridgeVersion ?? MIN_BRIDGE_VERSION,
    );
    if (signal.type === "rejected" && next.status === "update_required") {
      // Assistant trop ancien : en session de maintenance, la connexion reste ouverte pour la mise
      // à jour ; sinon le bridge ferme, on abandonne aussitôt.
      if (!next.maintenance) {
        this.clearWatchdog();
        this.release(undefined);
      }
      this.emit(next);
      return;
    }
    const abandoned = signal.type === "rejected" ? applyAttemptTimeout(next) : null;
    if (abandoned?.status === "rejected") {
      // Refus fatal : on ferme tout de suite (les événements tardifs sont ignorés) sans attendre le
      // chien de garde, qu'un bridge bavard réarmerait indéfiniment.
      this.clearWatchdog();
      this.release(undefined);
      this.emit(abandoned);
      return;
    }
    this.emit(next);
  }

  private onClosed(code: number): void {
    this.session = null;
    this.clearWatchdog();
    const next = applyClose(this.current, code);
    // Refus fatal : aucune reconnexion, donc ni délai ni tirage d'aléa.
    if (next.status === "rejected" || next.status === "update_required") {
      this.emit(next);
      return;
    }
    this.scheduleReconnect(next);
  }

  /** Émet l'état « déconnecté » décidé par le domaine, puis programme la reconnexion. */
  private scheduleReconnect(next: BridgeState): void {
    if (this.credential.kind === "code" && this.codeSent) {
      // Le code (à usage unique) est parti sans qu'un token en revienne : peut-être consommé, on ne
      // le renvoie pas. Ce n'est pas un refus du bridge (saturation, silence…) : liaison interrompue.
      this.emit(this.pairingInterrupted(next));
      return;
    }
    const delay = this.backoff();
    this.emit(next);
    // Un abonné peut avoir arrêté la connexion en réaction à l'état émis : pas de reconnexion.
    if (!this.active) return;
    this.cancelReconnect = this.deps.scheduler.schedule(delay, () => this.open());
  }

  private pairingInterrupted(next: BridgeState): BridgeState {
    return {
      ...next,
      status: "rejected",
      rejection: "pairing_interrupted",
      bridgeVersion: null,
      lastHeartbeat: null,
    };
  }

  private backoff(): number {
    return computeBackoff(this.current.attempt, () => this.deps.random.next());
  }

  private armWatchdog(): void {
    this.armTimeout(HEARTBEAT_TIMEOUT_MS);
  }

  /** Programme l'abandon de la connexion courante (chien de garde ou délai d'ouverture). */
  private armTimeout(delayMs: number): void {
    this.clearWatchdog();
    this.cancelWatchdog = this.deps.scheduler.schedule(delayMs, () => {
      // Silence trop long ou ouverture bloquée : connexion morte. Un refus fatal déjà reçu est
      // définitif (pas de reconnexion avec le même code).
      this.cancelWatchdog = null;
      this.release(undefined);
      const next = applyAttemptTimeout(this.current);
      if (next.status === "rejected" || next.status === "update_required") {
        this.emit(next);
        return;
      }
      this.scheduleReconnect(next);
    });
  }

  private clearWatchdog(): void {
    this.cancelWatchdog?.();
    this.cancelWatchdog = null;
  }

  private clearTimers(): void {
    this.cancelReconnect?.();
    this.cancelReconnect = null;
    this.clearWatchdog();
  }

  /** Abandonne la connexion courante en la fermant ; l'échec de fermeture est sans importance. */
  private release(code: number | undefined): void {
    const handle = this.session?.handle;
    this.session = null;
    if (!handle) return;
    try {
      handle.close(code);
    } catch {
      // déjà fermée
    }
  }
}
