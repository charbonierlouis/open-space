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

/** Ce que l'utilisateur doit saisir en plus de son accord. */
export type LinkCollects = "none" | "environment" | "access_key";

/** Demande de liaison prête à être affichée dans le terminal : tout le texte est déjà neutralisé. */
export interface LinkPrompt {
  title: string;
  lines: string[];
  warnings: string[];
  collects: LinkCollects;
  /** Question posée dans le terminal ; absente : « Relier cet outil ? ». */
  question?: string;
}

const safe = (text: string): string => neutralizeControlCharacters(text);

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
  return {
    title: `Demande de liaison de l'outil « ${safe(input.name)} »`,
    lines: [
      `  Origine : ${safe(input.origin)}`,
      `  Outil : ${safe(input.name)} (${safe(input.toolId)})`,
      ...lines,
      `  Empreinte : ${shortFingerprint(input.fingerprint)}`,
    ],
    warnings: warnings.map(safe),
    collects,
  };
}
