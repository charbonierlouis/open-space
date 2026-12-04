import type { BrowserSensitiveReason } from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../text/neutralize";
import type { ElementFacts } from "./element-facts";

/** Longueur maximale de la cible lisible d'une entrée du journal (alignée sur le protocole). */
export const MAX_TARGET_LENGTH = 120;

/**
 * Cible lisible : rôle (ou balise) et nom accessible, ex. `button « Passer la commande »`. Texte
 * venu de la page : neutralisé et borné. Ne contient JAMAIS la valeur d'un champ.
 */
export function describeElement(facts: ElementFacts): string {
  const label = facts.role ?? facts.tag;
  const name = facts.name?.replace(/\s+/g, " ").trim();
  const text = neutralizeControlCharacters(name ? `${label} « ${name} »` : label);
  return text.length > MAX_TARGET_LENGTH ? `${text.slice(0, MAX_TARGET_LENGTH - 1)}…` : text;
}

const REASON_TEXT: Record<BrowserSensitiveReason, string> = {
  form_submit: "Envoi d'un formulaire",
  purchase: "Bouton de paiement ou de commande",
  download: "Téléchargement d'un fichier",
  domain_not_allowed: "Domaine hors de la liste autorisée",
  password_field: "Champ de mot de passe",
  blocked_url: "Adresse non autorisée (seules http et https le sont)",
  file_upload: "Envoi de fichier",
};

/** Raison affichée à l'utilisateur dans la demande d'accord (`url` : déjà affichable). */
export function permissionReasonText(reason: BrowserSensitiveReason, url: string): string {
  return `${REASON_TEXT[reason]} — page : ${url}`;
}

/** Résultat d'outil renvoyé à l'agent quand l'action est refusée sans demande. */
export function refusalMessage(reason: BrowserSensitiveReason): string {
  const next =
    "Demande à l'utilisateur de prendre la main sur le navigateur pour cette étape, puis attends sa réponse ; ne cherche pas à contourner.";
  switch (reason) {
    case "password_field":
      return `Refusé : l'agent ne saisit jamais de mot de passe. ${next}`;
    case "blocked_url":
      return `Refusé : seules les adresses http et https sont autorisées. ${next}`;
    case "file_upload":
      return `Refusé : l'agent n'envoie pas de fichier. ${next}`;
    default:
      return `Refusé : action non autorisée (${REASON_TEXT[reason].toLowerCase()}). ${next}`;
  }
}
