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
  /** Une clé est déjà rangée pour cet identifiant ET cette empreinte (ex. importée, #148). */
  storedCredential?: boolean;
}

/** Ce que l'utilisateur doit saisir en plus de son accord. */
export type LinkCollects = "none" | "environment" | "access_key" | "oauth_client";

/** Demande de liaison prête à être affichée dans le terminal : tout le texte est déjà neutralisé. */
export interface LinkPrompt {
  title: string;
  lines: string[];
  warnings: string[];
  collects: LinkCollects;
  /** Question posée dans le terminal ; absente : « Relier cet outil ? ». */
  question?: string;
  /** Une clé est déjà rangée : une saisie vide la garde (les afficheurs adaptent leur libellé). */
  storedCredential?: boolean;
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

/**
 * Saisie qui, quand une clé est déjà rangée, la SUPPRIME au lieu de la garder ou de la remplacer
 * (geste explicite : champ de clé, ou premier nom de variable). Jamais interprétée sans clé rangée.
 */
export const CLEAR_STORED_CREDENTIAL_INPUT = "-";

/** Dit à l'utilisateur qu'une saisie vide garde la clé rangée (elle n'est jamais affichée). */
export const STORED_CREDENTIAL_LINE =
  "Une clé est déjà rangée sur cet ordinateur : Entrée pour la garder, ou saisissez-en une nouvelle.";

const safe = (text: string): string => neutralizeControlCharacters(text);

/** Coupe à `max` caractères au plus, avec « … » quand le texte est tronqué. */
const cap = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** `npx -y paquet` sans version fixée : le code exécuté change à chaque lancement. */
function isUnpinnedNpx(program: string, args: readonly string[]): boolean {
  const base = program.split(/[/\\]/).pop() ?? "";
  if (!/^npx(?:\.cmd|\.exe)?$/i.test(base)) return false;
  if (!args.some((arg) => arg === "-y" || arg === "--yes")) return false;
  const pkg = args.find((arg) => !arg.startsWith("-"));
  return pkg !== undefined && pkg.lastIndexOf("@") <= 0;
}

/** Interpréteur lancé avec du code en argument (`node -e`, `python -c`, `bash -c`, `sh -c`). */
function isInlineEvaluation(program: string, args: readonly string[]): boolean {
  const base = (program.split(/[/\\]/).pop() ?? "").replace(/\.(?:exe|cmd)$/i, "").toLowerCase();
  if (/^(?:bash|sh|zsh|dash|fish)$/.test(base)) return args.includes("-c");
  if (/^python[\d.]*$/.test(base)) return args.includes("-c");
  if (/^(?:node|deno|bun)$/.test(base)) {
    return args.some(
      (arg) => arg === "-e" || arg === "--eval" || arg === "-p" || arg === "--print",
    );
  }
  return false;
}

// eslint-disable-next-line no-control-regex -- vérification d'ASCII imprimable
const NON_ASCII = /[^\u0000-\u007f]/u;

function describeTarget(target: ResolvedTool): { lines: string[]; warnings: string[] } {
  switch (target.kind) {
    case "stdio": {
      const warnings = ["Cette commande s'exécutera sur cet ordinateur avec vos droits."];
      if (isUnpinnedNpx(target.program, target.args)) {
        warnings.push(
          "« npx -y » sans version fixée : le code téléchargé et exécuté peut changer à chaque lancement.",
        );
      }
      if (isInlineEvaluation(target.program, target.args)) {
        warnings.push(
          "Interpréteur avec évaluation en ligne (-e, -c) : le code passé en argument s'exécute tel quel.",
        );
      }
      if (target.args.some((arg) => NON_ASCII.test(arg))) {
        warnings.push(
          "Des arguments contiennent des caractères non ASCII (ils peuvent imiter d'autres lettres).",
        );
      }
      return {
        lines: [
          `  Programme : ${safe(target.program)}`,
          ...(target.args.length > 0
            ? ["  Arguments :", ...target.args.map((arg, i) => `    ${i + 1}. ${safe(arg)}`)]
            : ["  Arguments : (aucun)"]),
        ],
        warnings,
      };
    }
    case "remote":
      return {
        lines: [`  Adresse (${target.transport}) : ${safe(target.url)}`],
        warnings: [
          "Les appels de l'agent seront envoyés à cette adresse exacte ; la clé n'est jamais envoyée ailleurs.",
          "L'annotation « lecture seule » des outils est déclarée par le serveur lui-même : le bridge ne peut pas la vérifier.",
        ],
      };
    case "plugin":
      return {
        lines: [`  Dossier du plugin : ${safe(target.realPath)}`],
        warnings: [
          "Un plugin peut contenir des hooks et des commandes qui s'exécutent sur cet ordinateur avec vos droits.",
          "Un plugin peut modifier les autorisations des outils (hooks).",
        ],
      };
  }
}

/** Texte de la demande de liaison : origine, nom, ce qui sera lancé, empreinte courte, avertissements. */
export function describeLinkRequest(input: LinkRequestInput): LinkPrompt {
  const { lines, warnings } = describeTarget(input.target);
  if (input.changed) {
    warnings.push(
      `Cette liaison remplace l'autorisation précédente de « ${safe(input.toolId)} » : l'ancienne clé ne sera plus utilisée.`,
    );
  }
  const collects: LinkCollects =
    input.target.kind === "stdio"
      ? "environment"
      : input.target.kind === "remote"
        ? "access_key"
        : "none";
  const keepStored = input.storedCredential === true && collects !== "none";
  return {
    title: cap(`Demande de liaison de l'outil « ${safe(input.name)} »`, MAX_PROMPT_TITLE),
    lines: [
      `  Origine : ${safe(input.origin)}`,
      `  Outil : ${safe(input.name)} (${safe(input.toolId)})`,
      ...lines,
      `  Empreinte : ${shortFingerprint(input.fingerprint)}`,
      ...(keepStored ? [`  ${STORED_CREDENTIAL_LINE}`] : []),
    ]
      .slice(0, MAX_PROMPT_LINES)
      .map((line) => cap(line, MAX_PROMPT_LINE)),
    warnings: warnings
      .slice(0, MAX_PROMPT_WARNINGS)
      .map((warning) => cap(safe(warning), MAX_PROMPT_WARNING)),
    collects,
    ...(keepStored ? { storedCredential: true } : {}),
  };
}
