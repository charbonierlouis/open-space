// Racine de composition du bridge : seul endroit qui connaît tous les adapters. Construit le disque,
// l'horloge, les minuteries, les secrets, le journal, le SDK Claude, le cœur (cas d'usage), le
// publieur d'événements et le serveur WebSocket. Utilisée par `index.ts` et par les tests de bout
// en bout, qui n'y substituent que `queryFn` (le SDK) et la destination du journal.
import { AuthenticateConnection } from "./application/authenticate-connection";
import { FINISH_RETENTION_MS, MAX_REPLAYED_FINISHES } from "@open-space/shared/contracts";
import type { Clock } from "./application/ports/clock";
import type { Logger } from "./application/ports/logger";
import type { PairingSecrets } from "./application/ports/pairing-secrets";
import type { Scheduler } from "./application/ports/scheduler";
import { createSessionCore } from "./application/session-core";
import {
  ClaudeAgentSessionLauncher,
  type QueryFn,
} from "./infrastructure/claude-sdk/claude-agent-session-launcher";
import type { BridgeConfig } from "./infrastructure/config/load-config";
import { NodeWorkspaceFileSystem } from "./infrastructure/fs/node-workspace-file-system";
import { ConsoleLogger } from "./infrastructure/system/console-logger";
import { CryptoIdGenerator } from "./infrastructure/system/crypto-id-generator";
import { CryptoPairingSecrets } from "./infrastructure/system/crypto-pairing-secrets";
import { NodeScheduler } from "./infrastructure/system/node-scheduler";
import { SystemClock } from "./infrastructure/system/system-clock";
import { formatEventLog } from "./interface/log/event-log";
import { BridgeEventPublisher } from "./interface/ws/bridge-event-publisher";
import { createBridgeServer, type BridgeServer } from "./interface/ws/bridge-server";
import { CommandDispatcher } from "./interface/ws/command-dispatcher";

/** Substitutions possibles à la composition (tests de bout en bout) ; tout est optionnel. */
export interface ComposeBridgeOptions {
  /** Remplace `query()` du SDK Claude Agent. */
  queryFn?: QueryFn;
  /** Destination des lignes du journal d'événements (journal console par défaut). */
  log?: (line: string) => void;
  logger?: Logger;
  pairingSecrets?: PairingSecrets;
  clock?: Clock;
  scheduler?: Scheduler;
}

/**
 * Assemble et démarre le bridge. `config.workspaceRoot` doit déjà être résolu
 * (`resolveWorkspaceRoot`). Les sessions d'agents appartiennent au bridge, pas à une connexion :
 * elles survivent aux déconnexions et leurs événements sont journalisés puis diffusés à toutes les
 * connexions authentifiées (le serveur n'existe qu'après le cœur, d'où la référence tardive).
 */
export async function composeBridge(
  config: BridgeConfig,
  options: ComposeBridgeOptions = {},
): Promise<BridgeServer> {
  const logger = options.logger ?? new ConsoleLogger();
  const log = options.log ?? ((line: string) => logger.info(line));
  const pairingSecrets = options.pairingSecrets ?? new CryptoPairingSecrets();
  const clock = options.clock ?? new SystemClock();
  const scheduler = options.scheduler ?? new NodeScheduler();
  const live: { server?: BridgeServer } = {};

  const core = createSessionCore({
    launcher: new ClaudeAgentSessionLauncher(options.queryFn),
    fs: new NodeWorkspaceFileSystem(),
    clock,
    scheduler,
    ids: new CryptoIdGenerator(),
    publisher: new BridgeEventPublisher((event) => {
      const line = formatEventLog(event);
      if (line) log(line);
      live.server?.broadcast(event);
    }, logger),
    workspaceRoot: config.workspaceRoot,
    maxConcurrentAgents: config.maxConcurrentAgents,
    finishedLog: { maxEntries: MAX_REPLAYED_FINISHES, retentionMs: FINISH_RETENTION_MS },
  });
  live.server = await createBridgeServer(config, {
    authenticate: new AuthenticateConnection(
      pairingSecrets,
      core.snapshotSessions,
      core.replayPendingPermissions,
    ),
    dispatcher: new CommandDispatcher(core),
    pairingSecrets,
    logger,
    scheduler,
    clock,
    shutdown: () => core.shutdown.execute(),
  });
  return live.server;
}
