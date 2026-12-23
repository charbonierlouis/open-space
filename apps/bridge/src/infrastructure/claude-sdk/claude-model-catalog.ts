import { startup, type Query } from "@anthropic-ai/claude-agent-sdk";
import type { AccountRow, ClaudeAccountProbe } from "../../application/ports/claude-account-probe";
import type { ModelCatalog, ModelRow } from "../../application/ports/model-catalog";
import {
  IDLE_QUERY_TIMEOUT_MS,
  defaultRemoveDir,
  withIdleQuery,
  type RemoveDirFn,
  type StartupFn,
} from "./idle-query";

/** Délai d'initialisation de la CLI pour lire les modèles. */
export const MODEL_CATALOG_TIMEOUT_MS = IDLE_QUERY_TIMEOUT_MS;

export type { RemoveDirFn, StartupFn };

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
    private readonly removeDir: RemoveDirFn = defaultRemoveDir,
    /** `claudeExecutable` : binaire Claude à lancer (#81) ; absent, celui du SDK. */
    private readonly options: { claudeExecutable?: string } = {},
  ) {}

  listModels(): Promise<ModelRow[]> {
    return this.handshake((init) =>
      init.models.map(({ value, resolvedModel }) => ({
        value,
        ...(resolvedModel ? { resolvedModel } : {}),
      })),
    );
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

  private handshake<T>(
    read: (init: Awaited<ReturnType<Query["initializationResult"]>>) => T,
  ): Promise<T> {
    return withIdleQuery(
      {
        startupFn: this.startupFn,
        removeDir: this.removeDir,
        claudeExecutable: this.options.claudeExecutable,
      },
      async (query) => read(await query.initializationResult()),
    );
  }
}
