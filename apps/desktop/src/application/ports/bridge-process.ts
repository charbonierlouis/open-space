import type { BridgeHostMessage } from "./bridge-host-message";
import type { AppUpdatePreparation } from "./app-updater";
import type { ConsentAnswer } from "./consent-presenter";

/** Ce que la coque transmet au bridge : jamais l'adresse d'écoute, toujours la boucle locale. */
export interface BridgeLaunchConfig {
  /** Racine des espaces de travail (`OPEN_SPACE_WORKSPACE_ROOT`). */
  workspaceRoot: string;
  /** Origins web autorisées en plus des défauts (`OPEN_SPACE_ALLOWED_ORIGINS`). */
  allowedOrigins: readonly string[];
}

/** Processus qui héberge le bridge (un processus utilitaire d'Electron). */
export interface BridgeProcess {
  /** Lance l'hôte du bridge ; lève si le processus ne peut pas être créé. */
  launch(config: BridgeLaunchConfig): void;
  isRunning(): boolean;
  /** Demande l'arrêt propre (comme Ctrl+C : sessions d'agents interrompues, serveur fermé). */
  requestStop(): void;
  /** Demande un code de lien à l'hôte (#80) ; la réponse arrive par `onMessage` avec le même `requestId`. */
  requestLinkCode(requestId: number): void;
  /** Demande le nombre d'agents au travail (#81) ; la réponse arrive par `onMessage` (`requestId`). */
  requestRunningAgents(requestId: number): void;
  /** Demande un contrôle de la session Claude (#157) ; le résultat arrive par `onMessage`. */
  requestClaudeSignInCheck(): void;
  /** Réponse de l'utilisateur à une demande d'accord local (#156) ; ne consigne jamais `decision`. */
  answerConsent(requestId: number, decision: ConsentAnswer): void;
  /** Avancement du téléchargement d'une mise à jour, renvoyé à l'hôte (#155). */
  reportUpdateProgress(requestId: number, percent: number): void;
  /** Résultat de la préparation d'une mise à jour, renvoyé à l'hôte (#155). */
  reportUpdatePrepared(requestId: number, result: AppUpdatePreparation): void;
  /** Arrêt forcé. */
  kill(): void;
  /** Message valide de l'hôte (les messages invalides sont écartés par l'adapter). */
  onMessage(listener: (message: BridgeHostMessage) => void): void;
  /** Fin du processus, `code` nul s'il a été tué par un signal. */
  onExit(listener: (code: number | null) => void): void;
}
