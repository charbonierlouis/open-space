import {
  lastPathSegment,
  type DesktopAssessment,
  type DesktopRefusal,
} from "./assess-desktop-connector";
import { TOOL_CONTROL_CHARACTERS } from "@open-space/shared/domain";
import type { DesktopDeclaration, DesktopTransport } from "./parse-desktop-config";

/** Vue d'un serveur de Claude Desktop sans aucun secret : ni valeur, ni chemin complet, ni argument. */
export interface DesktopConnectorSummary {
  originalName: string;
  /** Nom proposé dans Claude Code (`null` si rien n'en reste). */
  proposedName: string | null;
  transport: DesktopTransport;
  /** NOM du programme (dernier segment du chemin), jamais le chemin. */
  program: string | null;
  /** Adresse nettoyée d'un serveur distant. */
  address: string | null;
  /** Nombre de clés `env` + `headers` (leurs valeurs ne sortent pas). */
  secretCount: number;
  importable: boolean;
  reason: DesktopRefusal | null;
}

const MAX_DISPLAY_LENGTH = 80;
/** Plafond du nombre de secrets affiché. */
const MAX_SECRET_COUNT = 99;
const CONTROL_OR_BIDI = new RegExp(
  `[${TOOL_CONTROL_CHARACTERS.source.slice(1, -1)}\\u200e\\u200f\\u061c\\u202a-\\u202e\\u2066-\\u2069]`,
  "g",
);

/** Texte venu du fichier, rendu inoffensif à l'affichage : sans contrôle ni bidi, longueur bornée. */
function neutralized(text: string): string {
  return text.replace(CONTROL_OR_BIDI, "").slice(0, MAX_DISPLAY_LENGTH);
}

export function summarizeDesktopConnector(
  declaration: DesktopDeclaration,
  assessment: DesktopAssessment,
): DesktopConnectorSummary {
  const program =
    declaration.transport === "stdio" &&
    typeof declaration.command === "string" &&
    declaration.command.trim() !== ""
      ? neutralized(lastPathSegment(declaration.command.trim()))
      : null;
  return {
    originalName: neutralized(declaration.name),
    proposedName: assessment.proposedName,
    transport: declaration.transport,
    program,
    address: assessment.importable ? (assessment.url ?? null) : null,
    secretCount: Math.min(
      MAX_SECRET_COUNT,
      Object.keys(declaration.env).length + Object.keys(declaration.headers).length,
    ),
    importable: assessment.importable,
    reason: assessment.importable ? null : assessment.reason,
  };
}
