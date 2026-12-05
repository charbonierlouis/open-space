import type { BridgeHostMessage, ShellToHostMessage } from "../domain/bridge-host-message";
import type { BridgeLaunchConfig, BridgeProcess } from "../application/ports/bridge-process";
import type { Logger } from "../application/ports/logger";
import { parseHostMessage } from "./host-messages";

/** Ce que l'adapter utilise d'un `UtilityProcess` d'Electron (le vrai est adapté dans `main.ts`). */
export interface UtilityProcessLike {
  postMessage(message: ShellToHostMessage): void;
  kill(): boolean;
  onMessage(listener: (message: unknown) => void): void;
  onExit(listener: (code: number) => void): void;
  onStdout(listener: (chunk: string) => void): void;
  onStderr(listener: (chunk: string) => void): void;
}

export interface ForkOptions {
  env: Record<string, string | undefined>;
  serviceName: string;
}

export type ForkFn = (
  modulePath: string,
  args: string[],
  options: ForkOptions,
) => UtilityProcessLike;

export interface ElectronBridgeProcessOptions {
  fork: ForkFn;
  /** Chemin du script hôte (fichier JS). */
  hostPath: string;
  /** Environnement hérité par l'hôte (celui de la coque). */
  baseEnv: Record<string, string | undefined>;
  logger: Logger;
}

/**
 * Variables d'adresse d'écoute retirées de l'environnement hérité : l'adresse est imposée par le
 * bridge (`127.0.0.1`), jamais par la coque ni par l'environnement.
 */
const LISTEN_ADDRESS_VARIABLES = ["OPEN_SPACE_BRIDGE_HOST", "OPEN_SPACE_HOST"];

/** Adapter du port `BridgeProcess` : le bridge tourne dans un `utilityProcess` (le Node d'Electron). */
export class ElectronBridgeProcess implements BridgeProcess {
  private child: UtilityProcessLike | null = null;
  private messageListener: (message: BridgeHostMessage) => void = () => {};
  private exitListener: (code: number | null) => void = () => {};

  constructor(private readonly options: ElectronBridgeProcessOptions) {}

  launch(config: BridgeLaunchConfig): void {
    if (this.child) throw new Error("Le bridge tourne déjà.");
    const { baseEnv, logger } = this.options;
    const env = { ...baseEnv };
    for (const name of LISTEN_ADDRESS_VARIABLES) delete env[name];
    const origins = [
      ...(baseEnv.OPEN_SPACE_ALLOWED_ORIGINS?.split(",").filter((o) => o.trim() !== "") ?? []),
      ...config.allowedOrigins,
    ];
    env.OPEN_SPACE_WORKSPACE_ROOT = config.workspaceRoot;
    env.OPEN_SPACE_ALLOWED_ORIGINS = [...new Set(origins)].join(",");

    const child = this.options.fork(this.options.hostPath, [], {
      env,
      serviceName: "open-space-bridge",
    });
    this.child = child;
    child.onMessage((raw) => {
      const message = parseHostMessage(raw);
      if (message) this.messageListener(message);
      else logger.error("Message invalide de l'hôte du bridge, écarté.");
    });
    child.onStdout((chunk) => this.forwardLines(chunk, (line) => logger.info(line)));
    child.onStderr((chunk) => this.forwardLines(chunk, (line) => logger.error(line)));
    child.onExit((code) => {
      if (this.child === child) this.child = null;
      this.exitListener(code);
    });
  }

  isRunning(): boolean {
    return this.child !== null;
  }

  requestStop(): void {
    this.child?.postMessage({ type: "stop" });
  }

  kill(): void {
    this.child?.kill();
  }

  onMessage(listener: (message: BridgeHostMessage) => void): void {
    this.messageListener = listener;
  }

  onExit(listener: (code: number | null) => void): void {
    this.exitListener = listener;
  }

  private forwardLines(chunk: string, write: (line: string) => void): void {
    for (const line of chunk.split(/\r?\n/)) {
      if (line.trim() !== "") write(`[bridge] ${line}`);
    }
  }
}
