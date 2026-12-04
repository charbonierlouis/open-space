import type { BrowserSensitiveReason } from "@open-space/shared/domain";
import { isDomainAllowed } from "./allowed-domains";
import type { BrowserPolicy } from "./browser-policy";
import type { ElementFacts } from "./element-facts";

/** Action demandée par l'agent, avec les faits établis dans la page. */
export type BrowserActionRequest =
  | { kind: "navigate"; url: string }
  | { kind: "click"; element: ElementFacts }
  | { kind: "type"; element: ElementFacts; submit: boolean }
  | { kind: "snapshot" }
  | { kind: "screenshot" };

/** Suite : accord de l'utilisateur (`ask`) ou refus sans demande, l'utilisateur prend la main (`refuse`). */
export type SensitiveHandling = "ask" | "refuse";

export function sensitiveHandling(reason: BrowserSensitiveReason): SensitiveHandling {
  switch (reason) {
    case "form_submit":
    case "purchase":
    case "download":
    case "domain_not_allowed":
      return "ask";
    case "password_field":
    case "blocked_url":
    case "file_upload":
      return "refuse";
  }
}

/** Mots d'un bouton ou lien de paiement (mots entiers : « payload » n'en est pas un). */
const PURCHASE_NAME =
  /(?<![\p{L}\p{N}])(?:acheter|achat|achetez|payer|payez|paiement|commander|commande|caisse|buy|purchase|checkout|pay|order)(?![\p{L}\p{N}])/iu;

const SAFE_SCHEMES = new Set(["http:", "https:"]);

function parseUrl(raw: string): URL | undefined {
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

/** Indice d'un secret dans un nom, un identifiant, un indice de saisie ou un libellé. */
export const PASSWORD_HINT = /pass(word)?|pwd|mot de passe|passcode|\bpin\b/i;

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "image",
  "file",
  "hidden",
]);

/**
 * Champ de mot de passe : type `password`, `autocomplete` de mot de passe, ou (heuristique) un champ
 * de saisie dont `name`, `id`, `placeholder` ou nom accessible évoque un secret (un site peut
 * déguiser son champ en `text`).
 */
export function isPasswordField(element: ElementFacts): boolean {
  if (element.tag !== "input" && element.tag !== "textarea") return false;
  if (element.type === "password") return true;
  const tokens = (element.autocomplete ?? "").toLowerCase().split(/\s+/);
  if (tokens.some((token) => token === "current-password" || token === "new-password")) return true;
  if (element.type !== undefined && NON_TEXT_INPUT_TYPES.has(element.type)) return false;
  return [element.htmlName, element.id, element.placeholder, element.name].some(
    (hint) => hint !== undefined && PASSWORD_HINT.test(hint),
  );
}

function isFileInput(element: ElementFacts): boolean {
  return element.tag === "input" && element.type === "file";
}

function isSubmitControl(element: ElementFacts): boolean {
  if (!element.inForm) return false;
  if (element.tag === "button") return element.type === "submit";
  return element.tag === "input" && (element.type === "submit" || element.type === "image");
}

function isPurchase(element: ElementFacts): boolean {
  return element.name !== undefined && PURCHASE_NAME.test(element.name);
}

/**
 * Sensibilité d'une action, `undefined` si elle est ordinaire. Ordre : refus (adresse hors
 * `http(s):`, envoi de fichier, mot de passe) ; puis demandes d'accord (téléchargement, paiement,
 * envoi de formulaire, domaine hors liste).
 */
export function classifyBrowserAction(
  request: BrowserActionRequest,
  policy: BrowserPolicy,
): BrowserSensitiveReason | undefined {
  switch (request.kind) {
    case "snapshot":
    case "screenshot":
      return undefined;
    case "navigate": {
      const url = parseUrl(request.url);
      if (!url || !SAFE_SCHEMES.has(url.protocol)) return "blocked_url";
      return isDomainAllowed(policy, url.hostname) ? undefined : "domain_not_allowed";
    }
    case "click":
      return classifyClick(request.element, policy);
    case "type":
      return classifyType(request.element, request.submit);
  }
}

function classifyClick(
  element: ElementFacts,
  policy: BrowserPolicy,
): BrowserSensitiveReason | undefined {
  const link = element.href === undefined ? undefined : parseUrl(element.href);
  if (element.href !== undefined && (!link || !SAFE_SCHEMES.has(link.protocol))) {
    return "blocked_url";
  }
  if (isFileInput(element)) return "file_upload";
  if (element.download) return "download";
  if (isPurchase(element)) return "purchase";
  if (isSubmitControl(element)) return "form_submit";
  if (link && !isDomainAllowed(policy, link.hostname)) return "domain_not_allowed";
  return undefined;
}

function classifyType(element: ElementFacts, submit: boolean): BrowserSensitiveReason | undefined {
  if (isFileInput(element)) return "file_upload";
  if (isPasswordField(element)) return "password_field";
  // Entrée dans un champ de formulaire l'envoie.
  if (submit && element.inForm) return "form_submit";
  return undefined;
}
