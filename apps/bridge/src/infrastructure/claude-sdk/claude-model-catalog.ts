import { startup, type Options, type Query, type WarmQuery } from "@anthropic-ai/claude-agent-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AccountRow, ClaudeAccountProbe } from "../../application/ports/claude-account-probe";
import type { ModelCatalog, ModelRow } from "../../application/ports/model-catalog";

/** Délai d'initialisation de la CLI pour lire les modèles. */
export const MODEL_CATALOG_TIMEOUT_MS = 15_000;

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
 * Adapter du port `ModelCatalog` : `startup()` du Claude Agent SDK lance la CLI et fait la poignée
 * de main `initialize`, SANS prompt (aucun tour de modèle, aucun jeton). L'authentification et
 * l'environnement sont ceux des sessions (rien de spécifique). Session minimale : aucun réglage de
 * fichier, aucun outil, aucun MCP, dossier de travail temporaire vide et neutre. La CLI est
 * arrêtée par `Query.close()` (arrêt forcé) et le dossier supprimé au mieux.
 */
export class ClaudeModelCatalog implements ModelCatalog, ClaudeAccountProbe {
  constructor(
    private readonly startupFn: StartupFn = (params) => startup(params),
    private readonly removeDir: RemoveDirFn = (path) => rm(path, { recursive: true, force: true }),
    /** `claudeExecutable` : binaire Claude à lancer (#81) ; absent, celui du SDK. */
    private readonly options: { claudeExecutable?: string } = {},
  ) {}

  listModels(): Promise<ModelRow[]> {
    return this.handshake((init) => init.models.map((model) => ({ value: model.value })));
  }

  /** Champs d'identification du compte (#157), sans l'e-mail ni l'organisation. */
  readAccount(): Promise<AccountRow> {
    return this.handshake(({ account }) => ({
      ...(account.tokenSource ? { tokenSource: account.tokenSource } : {}),
      ...(account.apiKeySource ? { apiKeySource: account.apiKeySource } : {}),
      ...(account.apiProvider ? { apiProvider: account.apiProvider } : {}),
      ...(account.subscriptionType ? { subscriptionType: account.subscriptionType } : {}),
      // Présence seulement : l'e-mail et l'organisation ne quittent jamais l'adapter.
      hasEmail: !!account.email,
      hasOrganization: !!account.organization,
    }));
  }

  private async handshake<T>(
    read: (init: Awaited<ReturnType<Query["initializationResult"]>>) => T,
  ): Promise<T> {
    const cwd = await mkdtemp(join(tmpdir(), "open-space-models-"));
    try {
      const options: Options = {
        cwd,
        settingSources: [],
        tools: [],
        allowedTools: [],
        mcpServers: {},
        strictMcpConfig: true,
        agents: {},
        persistSession: false,
        ...(this.options.claudeExecutable === undefined
          ? {}
          : { pathToClaudeCodeExecutable: this.options.claudeExecutable }),
      };
      let warm: WarmQuery | undefined;
      let query: Query | undefined;
      const stop = new AbortController();
      try {
        warm = await this.startupFn({ options, initializeTimeoutMs: MODEL_CATALOG_TIMEOUT_MS });
        query = warm.query(noPrompt(stop.signal));
        return read(await query.initializationResult());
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
      await this.removeDir(cwd).catch(() => {});
    }
  }
}
