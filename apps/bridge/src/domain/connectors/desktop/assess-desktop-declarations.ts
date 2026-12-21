import { normalizeMcpServerName } from "../mcp-server-name";
import { assessDesktopConnector, type DesktopAssessment } from "./assess-desktop-connector";
import type { DesktopDeclaration } from "./parse-desktop-config";

/**
 * Évalue TOUTES les entrées d'un fichier de Claude Desktop, dans l'ordre. Deux entrées peuvent donner
 * le même nom proposé (`my server` et `my_server` → `my-server`) : la première reste importable, les
 * suivantes sont refusées en `duplicate_name` (le nom d'une entrée refusée n'est pas réservé).
 */
export function assessDesktopDeclarations(
  declarations: readonly DesktopDeclaration[],
  existingNames: readonly string[],
): DesktopAssessment[] {
  const taken = new Set<string>();
  return declarations.map((declaration): DesktopAssessment => {
    const assessment = assessDesktopConnector(declaration, existingNames);
    if (!assessment.importable) return assessment;
    const key = normalizeMcpServerName(assessment.proposedName).toLowerCase();
    if (taken.has(key)) {
      return {
        importable: false,
        reason: "duplicate_name",
        proposedName: assessment.proposedName,
      };
    }
    taken.add(key);
    return assessment;
  });
}
