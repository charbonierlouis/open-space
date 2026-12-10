import { BROWSER_TOOL_ID, MAX_TOOL_ID_LENGTH } from "@open-space/shared/domain";

/** Identifiant de repli quand le nom ne contient ni lettre ni chiffre. */
const FALLBACK_ID = "outil";

/** Slug : minuscules et chiffres séparés par des tirets simples (accents retirés). */
function slugOf(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Coupe à `max` caractères sans laisser de tiret final. */
function cut(slug: string, max: number): string {
  return slug.slice(0, max).replace(/-+$/, "");
}

/**
 * Identifiant SUGGÉRÉ d'un outil importé : slug du nom (conforme à `TOOL_ID_PATTERN`, au plus
 * `MAX_TOOL_ID_LENGTH`), jamais `browser` (réservé), différent de ceux de `taken` (suffixe `-2`,
 * `-3`…). Le site peut le changer.
 */
export function suggestToolId(name: string, taken: ReadonlySet<string>): string {
  const slug = slugOf(name) || FALLBACK_ID;
  let id = cut(slug, MAX_TOOL_ID_LENGTH);
  for (let n = 2; taken.has(id) || id === BROWSER_TOOL_ID; n += 1) {
    const suffix = `-${n}`;
    id = `${cut(slug, MAX_TOOL_ID_LENGTH - suffix.length)}${suffix}`;
  }
  return id;
}
