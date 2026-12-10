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

/** Lecteurs possibles : un objet constant par type MIME de la table partagée (référence stable). */
const PLAYBACKS: Readonly<
  Record<"audio" | "video", Readonly<Record<string, { element: "audio" | "video"; mime: string }>>>
> = {
  audio: {
    "audio/mpeg": { element: "audio", mime: "audio/mpeg" },
    "audio/wav": { element: "audio", mime: "audio/wav" },
  },
  video: {
    "video/mp4": { element: "video", mime: "video/mp4" },
    "video/webm": { element: "video", mime: "video/webm" },
  },
};

/**
 * Lecteur d'un livrable audio ou vidéo (#153) : l'élément et le type MIME du `Blob`, pris dans la
 * table partagée (jamais reniflé dans le contenu) ; `null` si le type et le MIME ne vont pas ensemble.
 * Le même type renvoie toujours le même objet : le lecteur n'est pas recréé (ni son adresse `blob:`,
 * ni la lecture) à chaque rendu.
 */
export function mediaPlayback(file: {
  kind: DeliverableKind;
  mime: string;
}): { element: "audio" | "video"; mime: string } | null {
  if (file.kind !== "audio" && file.kind !== "video") return null;
  const table = PLAYBACKS[file.kind];
  return Object.hasOwn(table, file.mime) ? (table[file.mime] ?? null) : null;
}
