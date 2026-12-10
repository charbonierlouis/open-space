import type {
  BridgeHostMessage,
  ShellToHostMessage,
} from "../application/ports/bridge-host-message";
import type { AppUpdatePreparation } from "../application/ports/app-updater";
import type { BridgeLaunchConfig, BridgeProcess } from "../application/ports/bridge-process";
import type { ConsentAnswer } from "../application/ports/consent-presenter";
import type { Logger } from "../application/ports/logger";
import { parseHostMessage } from "./host-messages";

/** Ce que l'adapter utilise d'un `UtilityProcess` d'Electron (le vrai est adapté dans `main.ts`). */
export interface UtilityProcessLike {
  postMessage(message: ShellToHostMessage): void;
  kill(): boolean;
  onMessage(listener: (message: unknown) => void): void;
  onExit(listener: (code: number) => void): void;
  /** Erreur fatale du moteur ; l'événement `exit` suit toujours. */
  onError(listener: (detail: string) => void): void;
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
  /**
   * Binaire Claude embarqué dans l'app empaquetée (#81), transmis au bridge
   * (`OPEN_SPACE_CLAUDE_EXECUTABLE`) : le SDK ne sait pas lancer celui de l'archive asar. Absent
   * (développement), l'environnement hérité est gardé.
   */
  claudeExecutable?: string;
  /**
   * Binaire natif d'esbuild embarqué, hors asar (#153), transmis au bridge (`ESBUILD_BINARY_PATH`) :
   * un processus ne se lance pas depuis l'archive. Absent (développement), l'environnement est gardé.
   */
  esbuildExecutable?: string;
}

/** Adapter du port `BridgeProcess` : le bridge tourne dans un `utilityProcess` (le Node d'Electron). */
export class ElectronBridgeProcess implements BridgeProcess {
  private child: UtilityProcessLike | null = null;
  private messageListener: (message: BridgeHostMessage) => void = () => {};
  private exitListener: (code: number | null) => void = () => {};

  constructor(private readonly options: ElectronBridgeProcessOptions) {}

  launch(config: BridgeLaunchConfig): void {
    if (this.child) throw new Error("Le bridge tourne déjà.");
    const { baseEnv, logger } = this.options;
    // Environnement complet transmis (comme pour le CLI) ; l'adresse d'écoute, elle, n'est pas
    // configurable : `loadConfig` impose 127.0.0.1.
    const env = { ...baseEnv };
    const origins = [
      ...(baseEnv.OPEN_SPACE_ALLOWED_ORIGINS?.split(",").filter((o) => o.trim() !== "") ?? []),
      ...config.allowedOrigins,
    ];
    env.OPEN_SPACE_WORKSPACE_ROOT = config.workspaceRoot;
    env.OPEN_SPACE_ALLOWED_ORIGINS = [...new Set(origins)].join(",");
    if (this.options.claudeExecutable !== undefined) {
      env.OPEN_SPACE_CLAUDE_EXECUTABLE = this.options.claudeExecutable;
    }
    if (this.options.esbuildExecutable !== undefined) {
      env.ESBUILD_BINARY_PATH = this.options.esbuildExecutable;
    }

    const child = this.options.fork(this.options.hostPath, [], {
      env,
      serviceName: "open-space-bridge",
    });
    this.child = child;
    child.onMessage((raw) => {
      const message = parseHostMessage(raw);
      if (message) this.messageListener(message);
      else {
        // Jamais le contenu du message : il pourrait porter un secret.
        logger.error("Message invalide de l'hôte du bridge, écarté.");
        // Demande d'accord illisible mais identifiable : refus immédiat, l'hôte n'attend pas 120 s.
        const id = invalidConsentRequestId(raw);
        if (id !== null) this.answerConsent(id, { approved: false });
      }
    });
    child.onError((detail) => logger.error(`Erreur fatale du processus du bridge : ${detail}`));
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

  requestLinkCode(requestId: number): void {
    this.child?.postMessage({ type: "issue-link-code", requestId });
  }

  requestRunningAgents(requestId: number): void {
    this.child?.postMessage({ type: "query-running-agents", requestId });
  }

  requestClaudeSignInCheck(): void {
    this.child?.postMessage({ type: "check-claude-sign-in" });
  }

  answerConsent(requestId: number, decision: ConsentAnswer): void {
    this.child?.postMessage({ type: "consent-response", requestId, decision });
  }

  reportUpdateProgress(requestId: number, percent: number): void {
    this.child?.postMessage({ type: "update-progress", requestId, percent });
  }

  reportUpdatePrepared(requestId: number, result: AppUpdatePreparation): void {
    this.child?.postMessage({ type: "update-prepared", requestId, result });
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

/** `requestId` d'un `consent-request` invalide, s'il est lisible (entier positif), sinon `null`. */
function invalidConsentRequestId(raw: unknown): number | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { type, requestId } = raw as { type?: unknown; requestId?: unknown };
  return type === "consent-request" &&
    typeof requestId === "number" &&
    Number.isInteger(requestId) &&
    requestId >= 0
    ? requestId
    : null;
}
