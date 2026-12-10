/**
 * Arbre JSON dépliable (#153). Modèle de vue pur : le rendu (`<details>` / `<summary>`, accessible au
 * clavier) ne construit les enfants d'un nœud que quand il est ouvert, pour que de gros fichiers
 * restent fluides.
 */

/** Enfants affichés par nœud ; le reste est compté (`hidden`). */
export const JSON_NODE_CHILD_LIMIT = 100;

/** Longueur maximale d'une chaîne affichée dans l'arbre. */
const JSON_STRING_LIMIT = 300;

export interface JsonEntry {
  readonly key: string;
  readonly value: unknown;
}

export type JsonNodeView =
  | {
      readonly kind: "object" | "array";
      readonly summary: string;
      readonly entries: readonly JsonEntry[];
      readonly hidden: number;
    }
  | { readonly kind: "string" | "number" | "boolean" | "null"; readonly text: string };

/** JSON analysé, ou échec (le texte est alors montré tel quel). `JSON.parse` garde `__proto__` comme donnée. */
export function parseJsonDocument(
  text: string,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

const count = (n: number, one: string, many: string) =>
  n === 0 ? "vide" : n === 1 ? `1 ${one}` : `${n} ${many}`;

export function describeJson(value: unknown): JsonNodeView {
  if (Array.isArray(value)) {
    return {
      kind: "array",
      summary: count(value.length, "élément", "éléments"),
      entries: value
        .slice(0, JSON_NODE_CHILD_LIMIT)
        .map((item, index) => ({ key: String(index), value: item as unknown })),
      hidden: Math.max(0, value.length - JSON_NODE_CHILD_LIMIT),
    };
  }
  if (typeof value === "object" && value !== null) {
    const keys = Object.keys(value);
    return {
      kind: "object",
      summary: count(keys.length, "clé", "clés"),
      entries: keys
        .slice(0, JSON_NODE_CHILD_LIMIT)
        .map((key) => ({ key, value: (value as Record<string, unknown>)[key] })),
      hidden: Math.max(0, keys.length - JSON_NODE_CHILD_LIMIT),
    };
  }
  if (typeof value === "string") {
    const text = JSON.stringify(value);
    return {
      kind: "string",
      text:
        text.length > JSON_STRING_LIMIT ? `${text.slice(0, JSON_STRING_LIMIT)}…"` : text,
    };
  }
  if (typeof value === "number") return { kind: "number", text: String(value) };
  if (typeof value === "boolean") return { kind: "boolean", text: String(value) };
  return { kind: "null", text: "null" };
}
