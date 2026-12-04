import { availableAliases, type AvailableModels } from "../domain/sessions/model-availability";
import type { Clock } from "./ports/clock";
import type { Logger } from "./ports/logger";
import type { ModelCatalog } from "./ports/model-catalog";

/** Durée de mémorisation d'une réponse connue. */
export const SUCCESS_TTL_MS = 60 * 60 * 1000;
/** Durée de mémorisation d'une réponse `unknown` (échec ou liste sans alias) : on réessaie vite. */
export const FAILURE_TTL_MS = 60 * 1000;

/**
 * Modèles accessibles (`models.check`) : interroge le catalogue au plus une fois à la fois, mémorise
 * la réponse en mémoire (Clock). Toute erreur donne `unknown` ; elle est journalisée sans détail
 * (le message d'une erreur du SDK pourrait contenir des données sensibles). Jamais d'erreur levée.
 */
export class CheckModels {
  private cached: { value: AvailableModels; expiresAt: number } | undefined;
  private inFlight: Promise<AvailableModels> | undefined;

  constructor(
    private readonly catalog: ModelCatalog,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  execute(): Promise<AvailableModels> {
    if (this.cached && this.clock.now() < this.cached.expiresAt) {
      return Promise.resolve(this.cached.value);
    }
    this.inFlight ??= this.query().finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async query(): Promise<AvailableModels> {
    let value: AvailableModels;
    try {
      value = availableAliases(await this.catalog.listModels());
    } catch {
      this.logger.error("[modèles] interrogation du catalogue impossible : accès inconnu");
      value = { status: "unknown" };
    }
    const ttl = value.status === "known" ? SUCCESS_TTL_MS : FAILURE_TTL_MS;
    this.cached = { value, expiresAt: this.clock.now() + ttl };
    return value;
  }
}
