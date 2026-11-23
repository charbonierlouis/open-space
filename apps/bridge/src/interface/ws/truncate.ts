import { MAX_EVENT_TEXT_LENGTH } from "@open-space/shared/contracts";

export interface Truncated<T> {
  value: T;
  /** `true` si au moins une chaîne a été coupée. */
  truncated: boolean;
}

/** Coupe une chaîne à `max` caractères (`String.length`), `MAX_EVENT_TEXT_LENGTH` par défaut. */
export function truncate(text: string, max: number = MAX_EVENT_TEXT_LENGTH): Truncated<string> {
  if (text.length <= max) return { value: text, truncated: false };
  // Ne coupe pas au milieu d'une paire de substitution UTF-16 (emoji…) : caractère orphelin sinon.
  const last = text.charCodeAt(max - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? max - 1 : max;
  return { value: text.slice(0, end), truncated: true };
}

/**
 * Tronque récursivement chaque chaîne d'une valeur JSON (objets et tableaux parcourus ; les
 * autres types sont conservés). Les références circulaires sont remplacées par `"[circulaire]"`.
 */
export function truncateDeep(
  input: unknown,
  max: number = MAX_EVENT_TEXT_LENGTH,
): Truncated<unknown> {
  let truncated = false;
  const seen = new WeakSet<object>();
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      const result = truncate(value, max);
      if (result.truncated) truncated = true;
      return result.value;
    }
    if (typeof value !== "object" || value === null) return value;
    if (seen.has(value)) return "[circulaire]";
    seen.add(value);
    const out = Array.isArray(value)
      ? value.map(walk)
      : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    seen.delete(value);
    return out;
  };
  const value = walk(input);
  return { value, truncated };
}
