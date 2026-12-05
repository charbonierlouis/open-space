// Point d'entrée embarquable du bridge (#79) : charge la configuration, résout la racine des espaces
// de travail et assemble le bridge (`composition.ts`). Réutilisé par le CLI (`index.ts`) et par la
// coque de bureau (`apps/desktop`, via `open-space-bridge/embedded`) : aucune logique dupliquée.
import { homedir } from "node:os";
import { resolveWorkspaceRoot } from "./application/resolve-workspace-root";
import { composeBridge, type ComposeBridgeOptions } from "./composition";
import { loadConfig, type BridgeConfig } from "./infrastructure/config/load-config";
import { NodeWorkspaceFileSystem } from "./infrastructure/fs/node-workspace-file-system";
import type { BridgeServer } from "./interface/ws/bridge-server";

export type { BridgeConfig } from "./infrastructure/config/load-config";
export type { BridgeServer } from "./interface/ws/bridge-server";
export type { PairingCodeDisplay } from "./application/ports/pairing-code-display";
export type { Logger } from "./application/ports/logger";
export { BRIDGE_VERSION } from "./interface/ws/bridge-server";

export interface EmbeddedBridgeOptions extends Omit<ComposeBridgeOptions, "onListening"> {
  /** Appelée quand le serveur écoute, avant l'émission du premier code, avec la configuration effective. */
  onListening?: (server: BridgeServer, config: BridgeConfig) => void;
  /** Variables d'environnement lues par `loadConfig` (processus courant par défaut). */
  env?: NodeJS.ProcessEnv;
  /** Dossier personnel (celui du système par défaut) ; réglable pour les tests. */
  home?: string;
}

export interface StartedBridge {
  server: BridgeServer;
  /** Configuration effective (racine des espaces de travail résolue). */
  config: BridgeConfig;
}

/**
 * Démarre le bridge. L'adresse d'écoute reste toujours `127.0.0.1` (imposée par `loadConfig`) :
 * aucune option ne permet de la changer.
 */
export async function startEmbeddedBridge(
  options: EmbeddedBridgeOptions = {},
): Promise<StartedBridge> {
  const { env = process.env, home = homedir(), onListening, ...compose } = options;
  const loaded = loadConfig(env, home);
  const config: BridgeConfig = {
    ...loaded,
    workspaceRoot: resolveWorkspaceRoot(new NodeWorkspaceFileSystem(), loaded.workspaceRoot, home),
  };
  const server = await composeBridge(config, {
    ...compose,
    ...(onListening ? { onListening: (listening) => onListening(listening, config) } : {}),
  });
  return { server, config };
}
