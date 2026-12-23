import { MODEL_ALIASES, type ModelAlias } from "@open-space/shared/domain";

/** Ligne du catalogue de modèles : seuls les identifiants sont lus, jamais le nom d'affichage. */
export interface ModelRow {
  /** Alias ou identifiant de version. */
  value: string;
  /** Modèle réel désigné par `value` (`default` → `claude-opus-5-6`), si le catalogue le donne. */
  resolvedModel?: string;
}

/** Modèles accessibles au compte : alias accessibles, ou inconnu (repli : tout est proposé). */
export type AvailableModels = { status: "known"; available: ModelAlias[] } | { status: "unknown" };

/**
 * Segments d'un identifiant, dont sa famille (`claude-opus-5-5`, `opus[1m]` → `opus`). Un alias contenu
 * dans un mot plus long (`opusplan`) n'en est pas un.
 */
function segments(id: string): string[] {
  return id.toLowerCase().split(/[^a-z0-9]+/);
}

/**
 * Alias de modèle accessibles d'après les lignes du catalogue : un alias l'est si une ligne relève de
 * sa famille, par sa valeur ou son modèle réel. Le catalogue ne liste pas toujours l'alias lui-même
 * (Opus peut n'y figurer que sous `default` ou un identifiant de version, #451).
 * Ordre de `MODEL_ALIASES`, sans doublon. Aucune ligne reconnue : `unknown`.
 * Seuls des alias sortent : jamais un identifiant de version ni un nom d'affichage.
 */
export function availableAliases(rows: readonly ModelRow[]): AvailableModels {
  const families = new Set(
    rows.flatMap((row) => [...segments(row.value), ...segments(row.resolvedModel ?? "")]),
  );
  const available = MODEL_ALIASES.filter((alias) => families.has(alias));
  return available.length === 0 ? { status: "unknown" } : { status: "known", available };
}
