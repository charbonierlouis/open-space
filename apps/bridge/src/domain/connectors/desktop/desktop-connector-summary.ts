import {
  lastPathSegment,
  type DesktopAssessment,
  type DesktopRefusal,
} from "./assess-desktop-connector";
import { desktopConnectorNameOf } from "./desktop-connector-name";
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

export function summarizeDesktopConnector(
  declaration: DesktopDeclaration,
  assessment: DesktopAssessment,
): DesktopConnectorSummary {
  const proposed = desktopConnectorNameOf(declaration.name);
  const program =
    declaration.transport === "stdio" &&
    typeof declaration.command === "string" &&
    declaration.command.trim() !== ""
      ? lastPathSegment(declaration.command.trim())
      : null;
  return {
    originalName: declaration.name,
    proposedName: proposed === "" ? null : proposed,
    transport: declaration.transport,
    program,
    address: assessment.importable ? (assessment.url ?? null) : null,
    secretCount: Object.keys(declaration.env).length + Object.keys(declaration.headers).length,
    importable: assessment.importable,
    reason: assessment.importable ? null : assessment.reason,
  };
}
