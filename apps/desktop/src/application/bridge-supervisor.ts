import type { BridgeHostMessage } from "./ports/bridge-host-message";
import { effectiveWorkspaceRoot } from "../domain/shell-settings";
import {
  bridgeFailed,
  bridgeListening,
  bridgeStarting,
  bridgeStopped,
  bridgeStopping,
  claudeApiKeyRejected,
  claudeSessionExpired,
  claudeSignInChecked,
  linkedPagesChanged,
  pairingCodeIssued,
  pairingLocked,
} from "../domain/shell-state";
import { AnswerConsentRequests } from "./answer-consent-requests";
import { errorMessage } from "./error-message";
import type { ConsentPresenter } from "./ports/consent-presenter";
import type { BridgeProcess } from "./ports/bridge-process";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";
import type { ShellStore } from "./shell-store";

/** Seule adresse acceptée : le bridge ne doit jamais être exposé sur le réseau. */
const LOOPBACK = "127.0.0.1";

/** Attente maximale de la réponse de l'hôte à une demande (code de lien, agents au travail). */
const LINK_CODE_TIMEOUT_MS = 2_000;

/** Demandes de mise à jour de l'application venues de l'hôte du bridge (#155). */
export interface UpdateRequestHandler {
  prepare(requestId: number): void;
  install(): void;
}

/** Résultat d'une demande de code de lien : le code et le port, ou « indisponible » (repli sans code). */
export type LinkCodeOutcome =
  { kind: "issued"; code: string; expiresAt: number; port: number } | { kind: "unavailable" };

/** Attente maximale de la sortie du processus après un arrêt forcé. */
const KILL_GRACE_MS = 2_000;

export interface BridgeSupervisorDeps {
  bridge: BridgeProcess;
  store: ShellStore;
  scheduler: Scheduler;
  logger: Logger;
  /** URL de l'app web : son origine est ajoutée aux origins autorisées du bridge. */
  webUrl: string;
  /** Dossier Documents de l'utilisateur (racine par défaut). */
  documentsDir: string;
  /** Délai maximal de l'arrêt propre avant l'arrêt forcé. */
  stopTimeoutMs: number;
  /** Affichage de l'accord local (#156) ; absent : toute demande est refusée. */
  consent?: ConsentPresenter;
}

/**
 * Cycle de vie du bridge hébergé : démarrer, arrêter proprement (comme Ctrl+C, avec délai maximal
 * puis arrêt forcé), redémarrer, et refléter les messages de l'hôte dans l'état de la coque.
 */
export class BridgeSupervisor {
  private readonly exitWaiters: Array<() => void> = [];
  private readonly linkCodeRequests = new Map<
    number,
    (issued: { code: string; expiresAt: number } | null) => void
  >();
  private nextRequestId = 0;
  private readonly runningAgentsRequests = new Map<number, (count: number | null) => void>();
  private updateHandler: UpdateRequestHandler | null = null;
  private readonly consent: AnswerConsentRequests;

  constructor(private readonly deps: BridgeSupervisorDeps) {
    this.consent = new AnswerConsentRequests(
      deps.consent ?? { present: () => Promise.resolve({ approved: false }) },
      (requestId, decision) => deps.bridge.answerConsent(requestId, decision),
      deps.logger,
    );
    deps.bridge.onMessage((message) => this.handleMessage(message));
    deps.bridge.onExit((code) => this.handleExit(code));
  }

  /** Branche la mise à jour de l'application (créée après le superviseur, qu'elle utilise pour l'arrêt). */
  onUpdateRequest(handler: UpdateRequestHandler): void {
    this.updateHandler = handler;
  }

  start(): void {
    const { bridge, store, webUrl, documentsDir, logger } = this.deps;
    if (bridge.isRunning()) return;
    store.update(bridgeStarting);
    try {
      bridge.launch({
        workspaceRoot: effectiveWorkspaceRoot(store.getSettings(), documentsDir),
        allowedOrigins: [new URL(webUrl).origin],
      });
    } catch (error) {
      logger.error("Le bridge n'a pas pu être lancé :", error);
      store.update((state) => bridgeFailed(state, errorMessage(error)));
    }
  }

  /** Demande à l'hôte un contrôle de la session Claude (#157), s'il tourne ; réponse par message. */
  checkClaudeSignIn(): void {
    if (this.deps.bridge.isRunning()) this.deps.bridge.requestClaudeSignInCheck();
  }

  /**
   * Demande un code de lien à l'hôte (#80). Indisponible hors de l'écoute, sur refus, ou sans réponse
   * sous 2 s : l'appelant retombe alors sur le site sans code. Le code n'est jamais consigné.
   */
  issueLinkCode(): Promise<LinkCodeOutcome> {
    const { bridge, store, scheduler } = this.deps;
    const state = store.getState();
    if (state.phase !== "listening" || state.port === null || !bridge.isRunning()) {
      return Promise.resolve({ kind: "unavailable" });
    }
    const port = state.port;
    const requestId = this.nextRequestId++;
    return new Promise<LinkCodeOutcome>((resolve) => {
      let cancel = () => {};
      const settle = (outcome: LinkCodeOutcome) => {
        if (!this.linkCodeRequests.delete(requestId)) return;
        cancel();
        resolve(outcome);
      };
      this.linkCodeRequests.set(requestId, (issued) =>
        settle(issued ? { kind: "issued", ...issued, port } : { kind: "unavailable" }),
      );
      cancel = scheduler.schedule(LINK_CODE_TIMEOUT_MS, () => settle({ kind: "unavailable" }));
      bridge.requestLinkCode(requestId);
    });
  }

  /**
   * Nombre d'agents au travail (#81), demandé à l'hôte : 0 quand aucun hôte ne tourne (ou s'il
   * s'arrête avant de répondre : ses sessions sont interrompues), `null` (inconnu) sans réponse
   * sous 2 s.
   */
  runningAgents(): Promise<number | null> {
    const { bridge, scheduler } = this.deps;
    if (!bridge.isRunning()) return Promise.resolve(0);
    const requestId = this.nextRequestId++;
    return new Promise<number | null>((resolve) => {
      let cancel = () => {};
      this.runningAgentsRequests.set(requestId, (count) => {
        if (!this.runningAgentsRequests.delete(requestId)) return;
        cancel();
        resolve(count);
      });
      cancel = scheduler.schedule(LINK_CODE_TIMEOUT_MS, () =>
        this.runningAgentsRequests.get(requestId)?.(null),
      );
      bridge.requestRunningAgents(requestId);
    });
  }

  async stop(): Promise<void> {
    const { bridge, store, scheduler, logger, stopTimeoutMs } = this.deps;
    if (!bridge.isRunning()) {
      // Une panne déjà signalée reste visible.
      if (store.getState().phase !== "failed") store.update(bridgeStopped);
      return;
    }
    store.update(bridgeStopping);
    const exited = new Promise<"exited">((resolve) =>
      this.exitWaiters.push(() => resolve("exited")),
    );
    bridge.requestStop();
    let cancel = () => {};
    const timeout = new Promise<"timeout">((resolve) => {
      cancel = scheduler.schedule(stopTimeoutMs, () => resolve("timeout"));
    });
    const outcome = await Promise.race([exited, timeout]);
    cancel();
    if (outcome === "timeout") {
      logger.error(`Arrêt propre trop long (${stopTimeoutMs} ms) : arrêt forcé du bridge.`);
      await this.kill();
      store.update(bridgeStopped);
    }
  }

  /**
   * Arrêt forcé, puis attente de la sortie réelle du processus (asynchrone) : sans elle, un
   * redémarrage verrait encore l'ancien processus et ne relancerait rien. Garde-fou : un processus
   * qui ne sort jamais ne bloque pas l'arrêt.
   */
  private async kill(): Promise<void> {
    const { bridge, scheduler } = this.deps;
    const exited = new Promise<void>((resolve) => this.exitWaiters.push(resolve));
    bridge.kill();
    let cancel = () => {};
    const guard = new Promise<void>((resolve) => {
      cancel = scheduler.schedule(KILL_GRACE_MS, resolve);
    });
    await Promise.race([exited, guard]);
    cancel();
  }

  async restart(): Promise<void> {
    await this.stop();
    this.start();
  }

  private handleMessage(message: BridgeHostMessage): void {
    const { store, logger, bridge } = this.deps;
    switch (message.type) {
      case "listening":
        if (message.host !== LOOPBACK) {
          // Défense en profondeur : jamais un bridge joignable depuis le réseau.
          const reason = `Le bridge écoute sur ${message.host} au lieu de ${LOOPBACK} : arrêt.`;
          logger.error(reason);
          store.update((state) => bridgeFailed(state, reason));
          bridge.kill();
          return;
        }
        store.update((state) => bridgeListening(state, message.port));
        return;
      case "failed":
        store.update((state) => bridgeFailed(state, message.message));
        return;
      case "pairing-code":
        store.update((state) =>
          pairingCodeIssued(state, { code: message.code, expiresAt: message.expiresAt }),
        );
        return;
      case "pairing-locked":
        store.update((state) => pairingLocked(state, message.until));
        return;
      case "linked-pages":
        store.update((state) => linkedPagesChanged(state, message.count));
        return;
      case "claude-session-expired":
        store.update(claudeSessionExpired);
        return;
      case "claude-api-key-rejected":
        store.update(claudeApiKeyRejected);
        return;
      case "claude-sign-in":
        store.update((state) => claudeSignInChecked(state, message.status));
        return;
      case "log":
        if (message.level === "error") logger.error(message.line);
        else logger.info(message.line);
        return;
      case "link-code":
        this.linkCodeRequests.get(message.requestId)?.({
          code: message.code,
          expiresAt: message.expiresAt,
        });
        return;
      case "link-code-refused":
        this.linkCodeRequests.get(message.requestId)?.(null);
        return;
      case "consent-request":
        this.consent.request(message.requestId, message.prompt);
        return;
      case "consent-cancel":
        this.consent.cancel(message.requestId);
        return;
      case "update-prepare":
        // Sans gestionnaire, un échec immédiat : l'hôte n'attend pas en vain.
        if (this.updateHandler) this.updateHandler.prepare(message.requestId);
        else bridge.reportUpdatePrepared(message.requestId, { kind: "failed" });
        return;
      case "update-install":
        this.updateHandler?.install();
        return;
      case "running-agents":
        this.runningAgentsRequests.get(message.requestId)?.(message.count);
        return;
      case "stopped":
        // La fin du processus (et non ce message) fait foi pour l'état.
        return;
    }
  }

  private handleExit(code: number | null): void {
    const { store } = this.deps;
    for (const waiter of this.exitWaiters.splice(0)) waiter();
    this.consent.cancelAll();
    // Plus personne pour répondre : les demandes de code de lien en attente se replient.
    for (const answer of [...this.linkCodeRequests.values()]) answer(null);
    // Ses sessions d'agents sont terminées avec lui.
    for (const answer of [...this.runningAgentsRequests.values()]) answer(0);
    const { phase } = store.getState();
    if (phase === "stopping") store.update(bridgeStopped);
    else if (phase === "starting" || phase === "listening") {
      store.update((state) =>
        bridgeFailed(
          state,
          `Le bridge s'est arrêté de façon inattendue (${code === null ? "signal" : `code ${code}`})`,
        ),
      );
    }
  }
}
