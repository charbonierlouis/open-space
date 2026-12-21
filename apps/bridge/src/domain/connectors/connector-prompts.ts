import { neutralizeControlCharacters } from "../text/neutralize";
import {
  MAX_PROMPT_LINE,
  MAX_PROMPT_LINES,
  MAX_PROMPT_QUESTION,
  MAX_PROMPT_TITLE,
  MAX_PROMPT_WARNING,
  MAX_PROMPT_WARNINGS,
  type LinkPrompt,
} from "../tools/link-prompt";
import type { ValidConnectorDraft } from "./connector-draft";

// Textes de l'accord LOCAL (terminal du bridge ou fenêtre de la coque) pour ajouter un connecteur à
// Claude Code ou en retirer un. Tout le texte est neutralisé ici : les afficheurs n'ont jamais à
// rejeter une demande trop longue (bornes `MAX_PROMPT_*`).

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

export interface AddConnectorPromptInput {
  /** Origine (déjà vérifiée) de la page qui demande l'ajout. */
  origin: string;
  draft: ValidConnectorDraft;
  /** Chemin absolu du programme résolu dans le `PATH` (commande locale). */
  resolvedProgram?: string;
}

export interface StdioCommandDetails {
  /** Lignes « Arguments » (neutralisées, numérotées). */
  argumentLines: string[];
  /** Avertissements : exécution locale, `npx -y` sans version, évaluation en ligne, non ASCII. */
  warnings: string[];
}

/**
 * Arguments affichés et avertissements d'une commande locale : partagé par l'accord d'ajout et celui
 * d'import. `program` est le programme réellement visé (pour un `.cmd`, le script cible).
 */
export function stdioCommandDetails(program: string, args: readonly string[]): StdioCommandDetails {
  const warnings = ["Cette commande s'exécutera sur cet ordinateur avec vos droits."];
  if (isUnpinnedNpx(program, args)) {
    warnings.push(
      "« npx -y » sans version fixée : le code téléchargé et exécuté peut changer à chaque lancement.",
    );
  }
  if (isInlineEvaluation(program, args)) {
    warnings.push(
      "Interpréteur avec évaluation en ligne (-e, -c) : le code passé en argument s'exécute tel quel.",
    );
  }
  if (args.some((arg) => NON_ASCII.test(arg))) {
    warnings.push(
      "Des arguments contiennent des caractères non ASCII (ils peuvent imiter d'autres lettres).",
    );
  }
  return {
    argumentLines:
      args.length > 0
        ? ["  Arguments :", ...args.map((arg, i) => `    ${i + 1}. ${safe(arg)}`)]
        : ["  Arguments : (aucun)"],
    warnings,
  };
}

function describeDraft(input: AddConnectorPromptInput): { lines: string[]; warnings: string[] } {
  const { draft } = input;
  if (draft.transport === "stdio") {
    const { argumentLines, warnings } = stdioCommandDetails(draft.program, draft.args);
    return {
      lines: [
        `  Programme : ${safe(draft.program)}`,
        ...(input.resolvedProgram === undefined
          ? []
          : [`  Chemin résolu : ${safe(input.resolvedProgram)}`]),
        ...argumentLines,
      ],
      warnings,
    };
  }
  return {
    lines: [`  Adresse (${draft.transport}) : ${safe(draft.url)}`],
    warnings: [
      "Claude Code et les agents d'Open Space enverront leurs appels à cette adresse exacte.",
      "L'annotation « lecture seule » des outils est déclarée par le serveur lui-même : le bridge ne peut pas la vérifier.",
    ],
  };
}

/**
 * Accord local d'un AJOUT (`connector.add`) : origine, nom, ce qui sera lancé ou contacté, et ce que
 * l'utilisateur peut saisir en plus, masqué (variables d'environnement pour une commande, en-tête pour
 * un serveur distant). Rien n'est écrit dans la configuration de Claude Code sans « oui ».
 */
export function describeAddConnector(input: AddConnectorPromptInput): LinkPrompt {
  const { lines, warnings } = describeDraft(input);
  const { draft } = input;
  return {
    title: cap(
      `Demande d'ajout du connecteur « ${safe(draft.name)} » à Claude Code`,
      MAX_PROMPT_TITLE,
    ),
    lines: [
      `  Origine : ${safe(input.origin)}`,
      `  Connecteur : ${safe(draft.name)}`,
      "  Destination : configuration Claude Code de l'utilisateur (portée utilisateur)",
      ...lines,
    ]
      .slice(0, MAX_PROMPT_LINES)
      .map((line) => cap(line, MAX_PROMPT_LINE)),
    warnings: warnings
      .slice(0, MAX_PROMPT_WARNINGS)
      .map((warning) => cap(safe(warning), MAX_PROMPT_WARNING)),
    collects: draft.transport === "stdio" ? "environment" : "access_key",
    question: cap(
      "Ajouter ce connecteur à Claude Code ? (oui/non, non par défaut) : ",
      MAX_PROMPT_QUESTION,
    ),
  };
}

export interface ImportDesktopConnectorPromptInput {
  /** Origine (déjà vérifiée) de la page qui demande l'import. */
  origin: string;
  /** Nom dans Claude Desktop et nom dans Claude Code : textes non fiables, neutralisés. */
  originalName: string;
  name: string;
  transport: "stdio" | "http" | "sse";
  /** Programme à lancer (chemin résolu) ; avec `script`, c'est `cmd` et `script` la cible. */
  program?: string;
  script?: string;
  /** Arguments du programme (ou du script cible) : montrés dans l'accord, qui reste sur l'ordinateur. */
  args?: readonly string[];
  /** Adresse nettoyée d'un serveur distant. */
  address?: string;
  /** L'adresse d'origine (requête, fragment ou identifiants) diffère de `address` : reprise, non affichée. */
  fullAddressKept?: boolean;
  /** NOMS des variables et des en-têtes repris : jamais leurs valeurs. */
  environmentNames: readonly string[];
  headerNames: readonly string[];
}

/**
 * Accord local d'un IMPORT depuis Claude Desktop : rien n'est saisi (la configuration, secrets compris,
 * est reprise du fichier de Claude Desktop), seuls les NOMS des variables et des en-têtes sont montrés.
 */
export function describeImportDesktopConnector(
  input: ImportDesktopConnectorPromptInput,
): LinkPrompt {
  const names = (label: string, list: readonly string[]): string[] =>
    list.length === 0 ? [] : [`  ${label} : ${list.map(safe).join(", ")}`];
  const details =
    input.transport === "stdio"
      ? stdioCommandDetails(input.script ?? input.program ?? "", input.args ?? [])
      : undefined;
  const target =
    details === undefined
      ? [`  Adresse (${input.transport}) : ${safe(input.address ?? "")}`]
      : [
          `  Programme : ${safe(input.program ?? "")}`,
          ...(input.script === undefined ? [] : [`  Script lancé : ${safe(input.script)}`]),
          ...details.argumentLines,
        ];
  const warnings =
    details === undefined
      ? ["Claude Code et les agents d'Open Space enverront leurs appels à cette adresse exacte."]
      : [...details.warnings];
  if (input.fullAddressKept === true) {
    warnings.push(
      "Attention : l'adresse complète (avec ses paramètres) est reprise de Claude Desktop, non affichée.",
    );
  }
  warnings.push(
    "La configuration, secrets compris, est copiée depuis Claude Desktop vers celle de Claude Code.",
  );
  return {
    title: cap(
      `Demande d'import du connecteur « ${safe(input.name)} » depuis Claude Desktop`,
      MAX_PROMPT_TITLE,
    ),
    lines: [
      `  Origine : ${safe(input.origin)}`,
      `  Connecteur : ${safe(input.name)} (nommé « ${safe(input.originalName)} » dans Claude Desktop)`,
      "  Source : configuration de Claude Desktop",
      "  Destination : configuration Claude Code de l'utilisateur (portée utilisateur)",
      ...target,
      ...names("Variables d'environnement (noms)", input.environmentNames),
      ...names("En-têtes (noms)", input.headerNames),
    ]
      .slice(0, MAX_PROMPT_LINES)
      .map((line) => cap(line, MAX_PROMPT_LINE)),
    warnings: warnings
      .slice(0, MAX_PROMPT_WARNINGS)
      .map((warning) => cap(safe(warning), MAX_PROMPT_WARNING)),
    collects: "none",
    question: cap(
      "Importer ce connecteur dans Claude Code ? (oui/non, non par défaut) : ",
      MAX_PROMPT_QUESTION,
    ),
  };
}

export interface RemoveConnectorPromptInput {
  origin: string;
  /** Nom du connecteur dans la configuration de l'utilisateur : texte non fiable, neutralisé. */
  name: string;
  transport: "stdio" | "http" | "sse" | "claudeai";
}

/** Accord local d'un RETRAIT (`connector.remove`) : rien n'est saisi, la réponse par défaut est non. */
export function describeRemoveConnector(input: RemoveConnectorPromptInput): LinkPrompt {
  return {
    title: cap(
      `Demande de retrait du connecteur « ${safe(input.name)} » de Claude Code`,
      MAX_PROMPT_TITLE,
    ),
    lines: [
      `  Origine : ${safe(input.origin)}`,
      `  Connecteur : ${safe(input.name)} (${input.transport})`,
      "  Portée : utilisateur (configuration Claude Code)",
    ].map((line) => cap(line, MAX_PROMPT_LINE)),
    warnings: [
      cap(
        "Le connecteur sera retiré de Claude Code : il ne sera plus disponible dans Claude Code ni pour les agents d'Open Space.",
        MAX_PROMPT_WARNING,
      ),
    ],
    collects: "none",
    question: cap(
      "Retirer ce connecteur de Claude Code ? (oui/non, non par défaut) : ",
      MAX_PROMPT_QUESTION,
    ),
  };
}

export interface TrustConnectorPromptInput {
  origin: string;
  /** Nom du connecteur dans la configuration de Claude Code : texte non fiable, neutralisé. */
  name: string;
  /** Source (portée) du connecteur : `user` (configuration Claude Code) ou `claudeai` (compte claude.ai). */
  source: "user" | "claudeai";
  transport: "stdio" | "http" | "sse" | "claudeai";
}

/**
 * Accord local d'une AUTORISATION AUTOMATIQUE (`connector.trust` avec `trusted: true`, #297) : cite le
 * nom ET la source du connecteur, et dit que les agents agiront chez le service sans demander. Rien
 * n'est saisi, la réponse par défaut est non. La désactivation, elle, n'affiche rien.
 */
export function describeTrustConnector(input: TrustConnectorPromptInput): LinkPrompt {
  return {
    title: cap(
      `Demande d'autorisation automatique du connecteur « ${safe(input.name)} »`,
      MAX_PROMPT_TITLE,
    ),
    lines: [
      `  Origine : ${safe(input.origin)}`,
      `  Connecteur : ${safe(input.name)} (${input.transport})`,
      `  Source : ${input.source}`,
    ].map((line) => cap(line, MAX_PROMPT_LINE)),
    warnings: [
      cap(
        "Tous les agents d'Open Space pourront utiliser TOUS les outils de ce connecteur sans demander, y compris pour écrire chez le service (modifier un fichier, fusionner une demande de changement…), dans toutes leurs tâches.",
        MAX_PROMPT_WARNING,
      ),
      cap(
        "L'autorisation ne vaut que pour ce connecteur tel qu'il est configuré maintenant ; vous pourrez la retirer à tout moment depuis Open Space.",
        MAX_PROMPT_WARNING,
      ),
    ],
    collects: "none",
    question: cap(
      "Autoriser ce connecteur automatiquement ? (oui/non, non par défaut) : ",
      MAX_PROMPT_QUESTION,
    ),
  };
}
