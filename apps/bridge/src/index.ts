// Racine de composition du bridge : construit les adapters (disque, horloge, minuteries, secrets,
// journal, SDK Claude), le cœur (cas d'usage), le publieur d'événements et le serveur WebSocket.
import { homedir } from "node:os";
import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { AuthenticateConnection } from "./application/authenticate-connection";
import { resolveWorkspaceRoot } from "./application/resolve-workspace-root";
import { createSessionCore } from "./application/session-core";
import { loadConfig } from "./infrastructure/config/load-config";
import { ClaudeAgentSessionLauncher } from "./infrastructure/claude-sdk/claude-agent-session-launcher";
import { NodeWorkspaceFileSystem } from "./infrastructure/fs/node-workspace-file-system";
import { ConsoleLogger } from "./infrastructure/system/console-logger";
import { CryptoIdGenerator } from "./infrastructure/system/crypto-id-generator";
import { CryptoPairingSecrets } from "./infrastructure/system/crypto-pairing-secrets";
import { NodeScheduler } from "./infrastructure/system/node-scheduler";
import { SystemClock } from "./infrastructure/system/system-clock";
import { formatEventLog } from "./interface/log/event-log";
import { BridgeEventPublisher } from "./interface/ws/bridge-event-publisher";
import {
  BRIDGE_VERSION,
  createBridgeServer,
  type BridgeServer,
} from "./interface/ws/bridge-server";
import { CommandDispatcher } from "./interface/ws/command-dispatcher";

async function main(): Promise<void> {
  const loaded = loadConfig();
  const fs = new NodeWorkspaceFileSystem();
  const config = {
    ...loaded,
    workspaceRoot: resolveWorkspaceRoot(fs, loaded.workspaceRoot, homedir()),
  };
  const logger = new ConsoleLogger();
  const pairingSecrets = new CryptoPairingSecrets();

  // Les sessions d'agents appartiennent au bridge, pas à une connexion : elles survivent aux
  // déconnexions et leurs événements sont journalisés puis diffusés à toutes les connexions
  // authentifiées (le serveur n'existe qu'après le cœur, d'où la référence tardive).
  const live: { server?: BridgeServer } = {};
  const publisher = new BridgeEventPublisher((event) => {
    const line = formatEventLog(event);
    if (line) logger.info(line);
    live.server?.broadcast(event);
  }, logger);

  const core = createSessionCore({
    launcher: new ClaudeAgentSessionLauncher(),
    fs,
    clock: new SystemClock(),
    scheduler: new NodeScheduler(),
    ids: new CryptoIdGenerator(),
    publisher,
    workspaceRoot: config.workspaceRoot,
    maxConcurrentAgents: config.maxConcurrentAgents,
  });
  const server = await createBridgeServer(config, {
    authenticate: new AuthenticateConnection(pairingSecrets, core.replayPendingPermissions),
    dispatcher: new CommandDispatcher(core),
    pairingSecrets,
    logger,
    shutdown: () => core.shutdown.execute(),
  });
  live.server = server;

  console.log(`Open Space bridge v${BRIDGE_VERSION} (protocole v${PROTOCOL_VERSION})`);
  console.log(`Écoute sur ws://${config.host}:${server.port}`);
  console.log(`Origins autorisées : ${config.allowedOrigins.join(", ")}`);
  console.log(`Racine des espaces de travail : ${config.workspaceRoot}`);
  console.log(`Agents simultanés max : ${config.maxConcurrentAgents}`);
  console.log("");
  console.log("Token d'appairage (à coller dans l'app) :");
  console.log(`  ${server.token}`);
  console.log("");

  let stopping = false;
  const shutdown = (signal: string): void => {
    if (stopping) {
      console.log(`${signal} reçu une seconde fois, sortie immédiate.`);
      process.exit(1);
    }
    stopping = true;
    console.log(`${signal} reçu, arrêt du bridge…`);
    void server.close().then(() => process.exit(0));
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  console.error("Échec du démarrage du bridge :", err instanceof Error ? err.message : err);
  process.exit(1);
});
