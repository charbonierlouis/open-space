import type { InboundBridgeMessage } from "../domain/bridge-message";
import type { BridgeCommand } from "../domain/commands";
import type { BridgeState } from "../domain/connection-state";
import type { Pairing, SavedPairing } from "../domain/pairing";
import type { PlatformSignals } from "../domain/desktop-download";
import type { ConnectionSignal } from "../domain/signals";

/** Ce que le transport signale au cœur, en termes du domaine (jamais de DTO du protocole). */
export interface TransportHandlers {
  /** La connexion est ouverte : l'authentification peut être envoyée. */
  onOpen(): void;
  /** Un message valide du bridge a été reçu, quel qu'il soit (preuve de vie). */
  onActivity(): void;
  /** Le message reçu est un signal de la connexion (poignée de main, battement). */
  onSignal(signal: ConnectionSignal): void;
  /** Le message reçu n'est pas un signal de connexion : transmis tel quel, sans être interprété. */
  onMessage(message: InboundBridgeMessage): void;
  /** La connexion est fermée (code WebSocket). */
  onClose(code: number): void;
}

export interface TransportHandle {
  send(command: BridgeCommand): void;
  /** Ferme la connexion ; après cet appel, plus aucun callback n'est délivré. */
  close(code?: number): void;
}

/**
 * Ouvre une connexion au bridge. L'adapter traduit `BridgeCommand` / `ConnectionSignal` ⇄ DTO.
 * Minutage : il est recommandé de ne délivrer aucun callback pendant `open()` (ils arrivent après
 * son retour). Le cœur tolère néanmoins un callback synchrone : une fermeture programme la
 * reconnexion, une ouverture déclenche l'authentification dès que le handle est disponible.
 */
export interface BridgeTransport {
  open(url: string, handlers: TransportHandlers): TransportHandle;
}

/** Persistance de l'appairage (le token peut être oublié sans perdre le port). */
export interface PairingStore {
  load(): SavedPairing;
  save(pairing: Pairing): void;
  /** Retient le port seul (non secret), avec ou sans code enregistré. */
  savePort(port: number): void;
  forgetToken(): void;
}

export interface Clock {
  now(): number;
}

export interface Scheduler {
  /**
   * Programme `task` dans `delayMs` ; renvoie l'annulation. Une tâche annulée ne s'exécute jamais
   * (même si l'annulation survient pendant l'exécution d'une autre tâche de la même échéance).
   */
  schedule(delayMs: number, task: () => void): () => void;
}

export interface Random {
  /** Nombre dans [0, 1[ (jitter du backoff). */
  next(): number;
}

export interface BridgeEndpoint {
  defaultPort(): number;
  urlFor(port: number): string;
}

/**
 * Fragment de l'adresse de la page (`#code=…&port=…`) : lu puis effacé, une seule fois. Le code
 * qu'il contient est à usage unique et ne doit rester ni dans l'historique de l'onglet ni en mémoire.
 */
export interface LinkFragment {
  /** Renvoie le fragment (dièse compris) et l'efface aussitôt ; `""` aux appels suivants. */
  take(): string;
}

/** Ce dont la mise à jour de l'assistant a besoin de la connexion : son état et l'envoi de la demande. */
export interface BridgeUpdatePort {
  readonly state: BridgeState;
  /** Envoie `bridge.update` ; `false` si la connexion ne le permet pas. */
  requestUpdate(requestId: string, force: boolean): boolean;
}

/** Génère l'identifiant d'une demande de mise à jour. */
export type NewRequestId = () => string;

/** Ce que le navigateur dit de son système (lecture asynchrone : l'architecture est une demande). */
export interface PlatformProbe {
  read(): Promise<PlatformSignals>;
}

/**
 * Signal « l'ordinateur est relié » entre les onglets d'Open Space ouverts sur le même navigateur
 * (#82). Il ne transporte JAMAIS le token : seul l'événement est signalé, chaque onglet se relie lui-même.
 */
export interface LinkedSignal {
  notifyPaired(): void;
  /** Écoute les autres onglets ; renvoie l'arrêt. */
  onPaired(listener: () => void): () => void;
}

/** Visibilité de l'onglet (la sonde de l'application se met en pause quand il est caché). */
export interface VisibilitySource {
  isVisible(): boolean;
  /** Prévient à chaque changement de visibilité ; renvoie l'arrêt. */
  onChange(listener: () => void): () => void;
}
