// Point d'entrée embarquable du bridge (#79) : charge la configuration, résout la racine des espaces
// de travail et assemble le bridge (`composition.ts`). Réutilisé par le CLI (`index.ts`) et par la
// coque de bureau (`apps/desktop`, via `open-space-bridge/embedded`) : aucune logique dupliquée.
import { homedir } from "node:os";
import type { ClaudeSignInCheck } from "./application/check-claude-sign-in";
import type { IssuedPairingCode } from "./domain/connection/pairing-desk";
import { resolveWorkspaceRoot } from "./application/resolve-workspace-root";
import { composeBridge, type ComposeBridgeOptions } from "./composition";
import { loadConfig, type BridgeConfig } from "./infrastructure/config/load-config";
import { NodeWorkspaceFileSystem } from "./infrastructure/fs/node-workspace-file-system";
import type { BridgeServer } from "./interface/ws/bridge-server";

export type { BridgeConfig } from "./infrastructure/config/load-config";
export type { BridgeServer } from "./interface/ws/bridge-server";
export type { IssuedPairingCode } from "./domain/connection/pairing-desk";
export type { PairingCodeDisplay } from "./application/ports/pairing-code-display";
export type { Logger } from "./application/ports/logger";
export type { ClaudeSignInCheck } from "./application/check-claude-sign-in";
export type { BridgeUpdater, UpdatePreparation } from "./application/ports/bridge-updater";
export { BRIDGE_VERSION } from "./infrastructure/config/bridge-version";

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
  /**
   * Émet un code de lien à usage unique (#80), valable 2 min, ni affiché ni journalisé ; `lockedUntil`
   * pendant un verrouillage. Réservé à la coque de bureau (le CLI l'ignore).
   */
  issueLinkCode(): IssuedPairingCode | { lockedUntil: number };
  /**
   * Contrôle de la session Claude (#157), sans tâche ni jeton consommé : identifiants présents
   * (abonnement, clé API, fournisseur externe), absents, ou `unknown` en cas d'échec.
   */
  checkClaudeSignIn(): Promise<ClaudeSignInCheck>;
  /** Nombre d'agents au travail (#81) : la coque ne redémarre pas pour une mise à jour s'il y en a. */
  runningAgents(): number;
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
  let issue: StartedBridge["issueLinkCode"] | undefined;
  let checkSignIn: StartedBridge["checkClaudeSignIn"] | undefined;
  let runningAgents: StartedBridge["runningAgents"] | undefined;
  const server = await composeBridge(config, {
    ...compose,
    onLinkCodeIssuer: (issuer) => (issue = issuer),
    onClaudeSignInChecker: (check) => (checkSignIn = check),
    onRunningAgentsReader: (read) => (runningAgents = read),
    ...(onListening ? { onListening: (listening) => onListening(listening, config) } : {}),
  });
  if (!issue) throw new Error("émetteur de codes de lien non assemblé");
  if (!checkSignIn) throw new Error("contrôle de la session Claude non assemblé");
  if (!runningAgents) throw new Error("lecture des agents au travail non assemblée");
  return {
    server,
    config,
    issueLinkCode: issue,
    checkClaudeSignIn: checkSignIn,
    runningAgents,
  };
}
