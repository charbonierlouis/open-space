import type { BridgeHostMessage } from "../../domain/bridge-host-message";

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
  /** Arrêt forcé. */
  kill(): void;
  /** Message valide de l'hôte (les messages invalides sont écartés par l'adapter). */
  onMessage(listener: (message: BridgeHostMessage) => void): void;
  /** Fin du processus, `code` nul s'il a été tué par un signal. */
  onExit(listener: (code: number | null) => void): void;
}
