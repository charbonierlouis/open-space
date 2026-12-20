import { spawn } from "node:child_process";
import type { McpServerConfiguration } from "../../domain/connectors/connector-draft";
import { ClaudeMcpCliError, type ClaudeMcpCli } from "../../application/ports/claude-mcp-cli";

/** Délai maximal d'une commande `claude mcp …` : ajouter ou retirer un serveur est local et rapide. */
export const CLAUDE_MCP_CLI_TIMEOUT_MS = 30_000;

export interface ClaudeRunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface ClaudeRunOptions {
  /** Entrée standard (la configuration d'un serveur, secrets compris) ; absente : rien n'est écrit. */
  input?: string | undefined;
  timeoutMs: number;
  signal?: AbortSignal | undefined;
}

/** Exécute un programme SANS shell ; rejette `ClaudeMcpCliError("timeout")` ou l'erreur de lancement. */
export type ClaudeRun = (
  file: string,
  args: string[],
  options: ClaudeRunOptions,
) => Promise<ClaudeRunResult>;

/** Sorties gardées au plus : elles ne servent qu'à classer l'échec, jamais à être montrées. */
const MAX_OUTPUT = 4_000;

/** Lance `file args` sans shell, écrit `input` sur l'entrée standard, tue le processus au délai. */
export const spawnClaude: ClaudeRun = (file, args, { input, timeoutMs, signal }) =>
  new Promise<ClaudeRunResult>((resolve, reject) => {
    let child;
    try {
      child = spawn(file, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    } catch (error) {
      reject(error);
      return;
    }
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let finished = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    const onAbort = () => child.kill();
    signal?.addEventListener("abort", onAbort, { once: true });
    const finish = (settle: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      settle();
    };
    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk.toString("utf8");
    });
    child.once("error", (error) => finish(() => reject(error)));
    child.once("close", (code) =>
      finish(() =>
        timedOut
          ? reject(new ClaudeMcpCliError("timeout"))
          : resolve({
              code,
              stdout: stdout.slice(0, MAX_OUTPUT),
              stderr: stderr.slice(0, MAX_OUTPUT),
            }),
      ),
    );
    child.stdin.once("error", () => {
      // Le processus a fermé son entrée avant de tout lire : l'issue se lit à sa sortie.
    });
    child.stdin.end(input);
  });

export interface ClaudeCodeMcpCliOptions {
  /** Chemin du binaire Claude, `null` s'il est introuvable. */
  resolveBinary: () => string | null;
  /** Exécution d'un programme ; absent : `spawnClaude`. */
  run?: ClaudeRun;
  timeoutMs?: number;
}

const ALREADY_EXISTS = /already exists/i;
const NOT_FOUND = /no mcp server found|not found/i;

/** Un nom qui commencerait par `-` serait lu comme une option par la CLI. */
const isSafeName = (name: string): boolean => name !== "" && !name.startsWith("-");

/**
 * Adapter du port `ClaudeMcpCli` (D4, D5) : `claude mcp add-json <nom> - --scope user` avec la
 * configuration JSON sur l'ENTRÉE STANDARD (jamais dans les arguments, visibles de tous les
 * processus), et `claude mcp remove <nom> --scope user`. Aucun shell : les arguments sont passés tels
 * quels. La sortie de la CLI ne sert qu'à classer l'échec ; elle n'est jamais retransmise.
 */
export class ClaudeCodeMcpCli implements ClaudeMcpCli {
  constructor(private readonly options: ClaudeCodeMcpCliOptions) {}

  async add(
    name: string,
    configuration: McpServerConfiguration,
    signal?: AbortSignal,
  ): Promise<void> {
    if (!isSafeName(name)) throw new ClaudeMcpCliError("failed");
    const result = await this.execute(
      ["mcp", "add-json", name, "-", "--scope", "user"],
      JSON.stringify(configuration),
      signal,
    );
    if (result.code === 0) return;
    throw new ClaudeMcpCliError(ALREADY_EXISTS.test(result.stderr) ? "already_exists" : "failed");
  }

  async remove(name: string, signal?: AbortSignal): Promise<"removed" | "not_found"> {
    if (!isSafeName(name)) throw new ClaudeMcpCliError("failed");
    const result = await this.execute(
      ["mcp", "remove", name, "--scope", "user"],
      undefined,
      signal,
    );
    if (result.code === 0) return "removed";
    if (NOT_FOUND.test(result.stderr)) return "not_found";
    throw new ClaudeMcpCliError("failed");
  }

  private async execute(
    args: string[],
    input: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<ClaudeRunResult> {
    const binary = this.options.resolveBinary();
    if (binary === null) throw new ClaudeMcpCliError("binary_not_found");
    try {
      return await (this.options.run ?? spawnClaude)(binary, args, {
        input,
        timeoutMs: this.options.timeoutMs ?? CLAUDE_MCP_CLI_TIMEOUT_MS,
        signal,
      });
    } catch (error) {
      if (error instanceof ClaudeMcpCliError) throw error;
      const code = (error as { code?: unknown } | null)?.code;
      throw new ClaudeMcpCliError(code === "ENOENT" ? "binary_not_found" : "failed");
    }
  }
}
