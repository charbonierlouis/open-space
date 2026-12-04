import { startup, type Options } from "@anthropic-ai/claude-agent-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ModelCatalog, ModelRow } from "../../application/ports/model-catalog";

/** Délai d'initialisation de la CLI pour lire les modèles. */
export const MODEL_CATALOG_TIMEOUT_MS = 15_000;

export type StartupFn = typeof startup;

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
 * toujours fermée, et le dossier supprimé.
 */
export class ClaudeModelCatalog implements ModelCatalog {
  constructor(private readonly startupFn: StartupFn = (params) => startup(params)) {}

  async listModels(): Promise<ModelRow[]> {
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
      };
      const warm = await this.startupFn({ options, initializeTimeoutMs: MODEL_CATALOG_TIMEOUT_MS });
      const stop = new AbortController();
      try {
        const init = await warm.query(noPrompt(stop.signal)).initializationResult();
        return init.models.map((model) => ({ value: model.value }));
      } finally {
        stop.abort();
        try {
          warm.close();
        } catch {
          // Fermeture au mieux : le sous-processus peut déjà être terminé.
        }
      }
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }
}
