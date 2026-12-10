import { err, ok, type Result } from "../domain/result";
import { inspectZip, type ZipLimits } from "./deliverable-zip";

/**
 * Document Word (`.docx`) affiché en HTML assaini (#153). Le fichier vient d'un agent : mammoth le
 * convertit, puis DOMPurify ne garde qu'une liste fermée de balises de mise en forme. Les deux
 * bibliothèques sont chargées à la demande (`import()`), hors du bundle initial.
 */

const NOT_DOCX = "Ce fichier n'est pas un document Word (.docx) valide.";
const TOO_LARGE =
  "Ce document est trop volumineux une fois décompressé : l'aperçu ne le convertit pas.";

const ALLOWED_TAGS = [
  "p",
  "br",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "sub",
  "sup",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "a",
  "img",
];
const ALLOWED_ATTR = ["href", "src", "alt", "colspan", "rowspan"];
const SAFE_LINK = /^(?:https?:|mailto:)/i;
const SAFE_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/i;

/**
 * HTML sans script ni gestionnaire d'événement : balises et attributs d'une liste fermée, liens
 * `http(s)` et `mailto` seulement (ouverts sans référent), images `data:` raster seulement (aucune
 * image distante : pas de pixel espion).
 */
export async function sanitizeDocumentHtml(html: string): Promise<string> {
  const { default: DOMPurify } = await import("dompurify");
  const purifier = DOMPurify(window);
  purifier.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
      const href = node.getAttribute("href");
      if (href !== null && !SAFE_LINK.test(href.trim())) node.removeAttribute("href");
      if (node.hasAttribute("href")) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
    }
    if (node.tagName === "IMG") {
      const src = node.getAttribute("src");
      if (src === null || !SAFE_IMAGE.test(src.trim())) node.remove();
    }
  });
  return purifier.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
}

/** Document Word converti en HTML assaini, ou un message d'erreur en français. */
export async function convertDocx(
  bytes: Uint8Array,
  limits?: ZipLimits,
): Promise<Result<string, string>> {
  const zip = inspectZip(bytes, limits);
  if (!zip.ok) return err(zip.error === "not_zip" ? NOT_DOCX : TOO_LARGE);
  try {
    const { default: mammoth } = await import("mammoth/mammoth.browser.min");
    const converted = await mammoth.convertToHtml(
      { arrayBuffer: bytes.slice().buffer },
      { externalFileAccess: false },
    );
    return ok(await sanitizeDocumentHtml(converted.value));
  } catch {
    return err(NOT_DOCX);
  }
}
