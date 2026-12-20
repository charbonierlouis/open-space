import type { startup } from "@anthropic-ai/claude-agent-sdk";
import { type Options, type Query, type WarmQuery } from "@anthropic-ai/claude-agent-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Délai d'initialisation de la CLI pour une lecture hors tâche. */
export const IDLE_QUERY_TIMEOUT_MS = 15_000;

/**
 * Options pour lire les serveurs MCP de l'utilisateur (#290, D3) : réglages `user` seulement, sans
 * `strictMcpConfig` ; la politique gérée neutralise les crochets de l'utilisateur et des projets
 * (aucun code de l'utilisateur ne s'exécute pendant une simple lecture).
 */
export const USER_MCP_OPTIONS = {
  settingSources: ["user"],
  managedSettings: { allowManagedHooksOnly: true },
  permissionMode: "default",
} satisfies Pick<Options, "settingSources" | "managedSettings" | "permissionMode">;

export type StartupFn = typeof startup;
export type RemoveDirFn = (path: string) => Promise<void>;

/**
 * Flux d'entrée d'un Query qui n'envoie JAMAIS de message utilisateur : il attend sans rien
 * produire jusqu'à ce que la CLI soit fermée. `WarmQuery` n'expose pas la poignée de main ; il faut
 * un `Query` (`query(flux)`) pour lire `initializationResult()`, sans qu'aucun tour ne démarre.
 */
function noPrompt(signal: AbortSignal): AsyncIterable<never> {
  return {
    [Symbol.asyncIterator]: () => ({
      next: () =>
        new Promise<IteratorResult<never>>((resolve) => {
          const done = () => resolve({ done: true, value: undefined });
          if (signal.aborted) done();
          else signal.addEventListener("abort", done, { once: true });
        }),
    }),
  };
}

/**
 * Lit quelque chose auprès de la CLI Claude SANS lancer de tour de modèle : `startup()` fait la
 * poignée de main `initialize`, sans prompt, donc sans jeton consommé. Session minimale : aucun
 * réglage de fichier, aucun outil, aucun MCP, dossier de travail temporaire vide et neutre. La CLI
 * est arrêtée par `Query.close()` (arrêt forcé) et le dossier supprimé au mieux.
 */
export async function withIdleQuery<T>(
  deps: {
    startupFn: StartupFn;
    removeDir: RemoveDirFn;
    /** Binaire Claude à lancer (#81) ; absent, celui du SDK. */
    claudeExecutable?: string | undefined;
    /**
     * Lecture des serveurs MCP de l'utilisateur (#290, D3) : les réglages `user` sont lus (c'est là
     * que vivent `~/.claude.json` et ses serveurs) et la configuration MCP n'est plus stricte ; les
     * crochets de l'utilisateur sont neutralisés. Absent : session minimale, sans rien lire.
     */
    userMcpServers?: boolean;
  },
  use: (query: Query) => Promise<T>,
  /** Arrêt demandé : la CLI est fermée et la lecture rejette. */
  signal?: AbortSignal,
): Promise<T> {
  const cwd = await mkdtemp(join(tmpdir(), "open-space-idle-"));
  try {
    const options: Options = {
      cwd,
      ...(deps.userMcpServers === true
        ? USER_MCP_OPTIONS
        : { settingSources: [], strictMcpConfig: true }),
      tools: [],
      allowedTools: [],
      mcpServers: {},
      agents: {},
      persistSession: false,
      ...(deps.claudeExecutable === undefined
        ? {}
        : { pathToClaudeCodeExecutable: deps.claudeExecutable }),
    };
    let warm: WarmQuery | undefined;
    let query: Query | undefined;
    const stop = new AbortController();
    try {
      warm = await deps.startupFn({ options, initializeTimeoutMs: IDLE_QUERY_TIMEOUT_MS });
      if (signal?.aborted) throw new Error("lecture interrompue");
      query = warm.query(noPrompt(stop.signal));
      let onAbort: (() => void) | undefined;
      const interrupted = new Promise<never>((_, reject) => {
        // La fermeture de la CLI se fait au `finally` ci-dessous (une seule fois).
        onAbort = () => {
          reject(new Error("lecture interrompue"));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
      });
      // Jamais de rejet non géré si la lecture se termine avant l'arrêt.
      interrupted.catch(() => {});
      try {
        return await Promise.race([use(query), interrupted]);
      } finally {
        if (onAbort) signal?.removeEventListener("abort", onAbort);
      }
    } finally {
      stop.abort();
      try {
        // Une fois `warm.query()` appelé, `warm.close()` est sans effet (SDK 0.3.x) : l'arrêt
        // forcé de la CLI passe par `Query.close()`. `warm.close()` seulement si `query()` a levé.
        if (query) query.close();
        else warm?.close();
      } catch {
        // Fermeture au mieux : le sous-processus peut déjà être terminé.
      }
    }
  } finally {
    // Nettoyage au mieux : un échec (ex. EBUSY sous Windows) n'annule pas un résultat obtenu.
    await deps.removeDir(cwd).catch(() => {});
  }
}

export const defaultRemoveDir: RemoveDirFn = (path) => rm(path, { recursive: true, force: true });
