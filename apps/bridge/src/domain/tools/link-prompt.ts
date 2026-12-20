import { neutralizeControlCharacters } from "../text/neutralize";
import { shortFingerprint, type ResolvedTool } from "./fingerprint";

export interface LinkRequestInput {
  /** Origine (déjà vérifiée) de la page qui demande la liaison. */
  origin: string;
  toolId: string;
  /** Nom affiché reçu de la page : texte non fiable. */
  name: string;
  fingerprint: string;
  /** Une autre empreinte est déjà autorisée pour cet identifiant : la liaison la remplace. */
  changed: boolean;
  target: ResolvedTool;
}

/** Ce que l'utilisateur doit saisir en plus de son accord (ajout d'un connecteur à Claude Code). */
export type LinkCollects = "none" | "environment" | "access_key";

/** Demande prête à être affichée sur l'ordinateur : tout le texte est déjà neutralisé. */
export interface LinkPrompt {
  title: string;
  lines: string[];
  warnings: string[];
  collects: LinkCollects;
  /** Question posée dans le terminal ; absente : « Relier cet outil ? ». */
  question?: string;
}

/**
 * Bornes garanties à la source : chaque caractère de contrôle ou invisible devient `[U+XXXX]` (8
 * caractères), un nom ou un chemin hostile peut donc s'allonger fortement. Les afficheurs (la coque de
 * bureau les valide à l'identique) n'ont ainsi jamais à rejeter une demande trop longue.
 */
export const MAX_PROMPT_TITLE = 500;
export const MAX_PROMPT_LINES = 200;
export const MAX_PROMPT_LINE = 4_000;
export const MAX_PROMPT_WARNINGS = 20;
export const MAX_PROMPT_WARNING = 1_000;
export const MAX_PROMPT_QUESTION = 500;

const safe = (text: string): string => neutralizeControlCharacters(text);

/** Coupe à `max` caractères au plus, avec « … » quand le texte est tronqué. */
const cap = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** Texte de la demande de liaison d'un plugin : origine, nom, dossier, empreinte courte, avertissements. */
export function describeLinkRequest(input: LinkRequestInput): LinkPrompt {
  const warnings = [
    "Un plugin peut contenir des hooks et des commandes qui s'exécutent sur cet ordinateur avec vos droits.",
    "Un plugin peut modifier les autorisations des outils (hooks).",
  ];
  if (input.changed) {
    warnings.push(`Cette liaison remplace l'autorisation précédente de « ${safe(input.toolId)} ».`);
  }
  return {
    title: cap(`Demande de liaison de l'outil « ${safe(input.name)} »`, MAX_PROMPT_TITLE),
    lines: [
      `  Origine : ${safe(input.origin)}`,
      `  Outil : ${safe(input.name)} (${safe(input.toolId)})`,
      `  Dossier du plugin : ${safe(input.target.realPath)}`,
      `  Empreinte : ${shortFingerprint(input.fingerprint)}`,
    ]
      .slice(0, MAX_PROMPT_LINES)
      .map((line) => cap(line, MAX_PROMPT_LINE)),
    warnings: warnings
      .slice(0, MAX_PROMPT_WARNINGS)
      .map((warning) => cap(safe(warning), MAX_PROMPT_WARNING)),
    collects: "none",
  };
}
