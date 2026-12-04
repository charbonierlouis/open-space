import { MODEL_ALIASES, type ModelAlias } from "@open-space/shared/domain";

/** Ligne du catalogue de modèles : seule la valeur (alias ou identifiant) est lue. */
export interface ModelRow {
  value: string;
}

/** Modèles accessibles au compte : alias accessibles, ou inconnu (repli : tout est proposé). */
export type AvailableModels = { status: "known"; available: ModelAlias[] } | { status: "unknown" };

/**
 * Alias de modèle accessibles d'après les lignes du catalogue : un alias l'est si une ligne a
 * `value === alias`. Ordre de `MODEL_ALIASES`, sans doublon. Aucune ligne reconnue : `unknown`.
 * Seuls des alias sortent : jamais un identifiant de version ni un nom d'affichage.
 */
export function availableAliases(rows: readonly ModelRow[]): AvailableModels {
  const values = new Set(rows.map((row) => row.value));
  const available = MODEL_ALIASES.filter((alias) => values.has(alias));
  return available.length === 0 ? { status: "unknown" } : { status: "known", available };
}
