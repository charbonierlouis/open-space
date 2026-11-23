import { AuthenticateConnection } from "../application/authenticate-connection";
import type { Logger } from "../application/ports/logger";
import type { PairingSecrets } from "../application/ports/pairing-secrets";
import { createSessionCore } from "../application/session-core";
import {
  ClaudeAgentSessionLauncher,
  type QueryFn,
} from "../infrastructure/claude-sdk/claude-agent-session-launcher";
import type { BridgeConfig } from "../infrastructure/config/load-config";
import { NodeWorkspaceFileSystem } from "../infrastructure/fs/node-workspace-file-system";
import { ConsoleLogger } from "../infrastructure/system/console-logger";
import { CryptoIdGenerator } from "../infrastructure/system/crypto-id-generator";
import { CryptoPairingSecrets } from "../infrastructure/system/crypto-pairing-secrets";
import { NodeScheduler } from "../infrastructure/system/node-scheduler";
import { SystemClock } from "../infrastructure/system/system-clock";
import { formatEventLog } from "../interface/log/event-log";
import { BridgeEventPublisher } from "../interface/ws/bridge-event-publisher";
import { createBridgeServer, type BridgeServer } from "../interface/ws/bridge-server";
import { CommandDispatcher } from "../interface/ws/command-dispatcher";

/** Réglages d'un serveur de test (tout est assemblé comme `index.ts`, avec des adapters Node). */
export interface TestBridgeServerOptions {
  /** Remplace `query()` du SDK Claude Agent. */
  queryFn?: QueryFn;
  /** Destination des lignes du journal d'événements (journal console par défaut). */
  log?: (line: string) => void;
  pairingSecrets?: PairingSecrets;
  logger?: Logger;
}

/**
 * Serveur du bridge complet pour les tests de bout en bout : mêmes assemblages que la racine de
 * composition (`index.ts`), SDK simulable via `queryFn`.
 */
export function createTestBridgeServer(
  config: BridgeConfig,
  options: TestBridgeServerOptions = {},
): Promise<BridgeServer> {
  const logger = options.logger ?? new ConsoleLogger();
  const log = options.log ?? ((line: string) => logger.info(line));
  const pairingSecrets = options.pairingSecrets ?? new CryptoPairingSecrets();
  let server: BridgeServer | undefined;
  const core = createSessionCore({
    launcher: new ClaudeAgentSessionLauncher(options.queryFn),
    fs: new NodeWorkspaceFileSystem(),
    clock: new SystemClock(),
    scheduler: new NodeScheduler(),
    ids: new CryptoIdGenerator(),
    publisher: new BridgeEventPublisher((event) => {
      const line = formatEventLog(event);
      if (line) log(line);
      server?.broadcast(event);
    }, logger),
    workspaceRoot: config.workspaceRoot,
    maxConcurrentAgents: config.maxConcurrentAgents,
  });
  return createBridgeServer(config, {
    authenticate: new AuthenticateConnection(pairingSecrets, core.replayPendingPermissions),
    dispatcher: new CommandDispatcher(core),
    pairingSecrets,
    logger,
    shutdown: () => core.shutdown.execute(),
  }).then((created) => {
    server = created;
    return created;
  });
}
