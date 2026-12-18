import { MAX_ORGANISATION_FIELD_LENGTH } from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../text/neutralize";

/** Texte rogné puis neutralisé ; `null` si non textuel ou hors bornes (jamais tronqué). */
export function boundedText(
  value: unknown,
  max: number,
  options: { keepNewlines: boolean; required: boolean },
): string | null {
  if (typeof value !== "string") return null;
  const text = neutralizeControlCharacters(value.trim(), { keepNewlines: options.keepNewlines });
  if (text.length > max || (options.required && text === "")) return null;
  return text;
}

/**
 * Identifiant fourni par le modèle : texte rogné non vide d'au plus `MAX_ORGANISATION_FIELD_LENGTH`
 * caractères, sans caractère de contrôle (un identifiant n'est jamais « neutralisé » : il ne
 * désignerait plus rien). `null` sinon.
 */
export function rawIdentifier(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  if (id === "" || id.length > MAX_ORGANISATION_FIELD_LENGTH) return null;
  return neutralizeControlCharacters(id) === id ? id : null;
}

/** Taille de l'entrée en octets (JSON) ; `null` si elle n'est pas sérialisable. */
export function inputBytes(raw: unknown): number | null {
  try {
    return new TextEncoder().encode(JSON.stringify(raw)).length;
  } catch {
    return null;
  }
}

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
