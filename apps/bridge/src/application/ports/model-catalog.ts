import type { ModelRow } from "../../domain/sessions/model-availability";

export type { ModelRow };

/** Catalogue des modèles du compte Claude de l'ordinateur (sans lancer de tâche ni consommer de jeton). */
export interface ModelCatalog {
  /** Lignes du catalogue ; rejette en cas d'échec ou de délai dépassé. */
  listModels(): Promise<ModelRow[]>;
}
