import type { DeliverableKind } from "@open-space/shared/domain";

/** Types MIME d'images affichables (ceux de la table partagée). */
const IMAGE_MIMES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
]);

/** Base64 d'octets, par tranches (un seul `String.fromCharCode(...)` déborderait la pile). */
export function toBase64(bytes: Uint8Array): string {
  const SLICE = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += SLICE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + SLICE));
  }
  return btoa(binary);
}

/**
 * Source d'une `<img>` : TOUJOURS une data URL base64, jamais du balisage. Un SVG, qui peut contenir
 * des scripts, n'est ainsi jamais inséré dans la page : affiché par `<img>`, ses scripts sont inertes.
 * Le type MIME vient de la table partagée (extension), jamais du contenu ; `null` si ce n'est pas
 * une image connue.
 */
export function imageDataUrl(file: {
  kind: DeliverableKind;
  mime: string;
  data: Uint8Array;
}): string | null {
  if (file.kind !== "image" || !IMAGE_MIMES.has(file.mime)) return null;
  return `data:${file.mime};base64,${toBase64(file.data)}`;
}
