import {
  MAX_TOOL_ID_LENGTH,
  TOOL_ID_PATTERN,
  type ToolLinkStatus,
} from "@open-space/shared/domain";
import type { ToolLinkReport } from "./link-status";

const REASON: Record<Exclude<ToolLinkStatus, "linked">, string> = {
  unlinked: "non relié sur cet ordinateur",
  changed: "modifié depuis sa liaison (à relier de nouveau)",
  awaiting_local_approval: "en attente d'accord sur l'ordinateur",
  unreachable: "injoignable",
  invalid: "référence refusée",
  unsupported: "pas encore pris en charge",
};

/**
 * Ajout au prompt système : les outils demandés mais NON chargés. N'emploie que l'identifiant (un
 * slug validé) et la raison : le nom et le message viennent de la page, donc d'une source non
 * fiable qui ne doit pas écrire dans le prompt de l'agent.
 */
export function unavailableToolsNotice(unavailable: readonly ToolLinkReport[]): string | undefined {
  if (unavailable.length === 0) return undefined;
  // Défense en profondeur : seuls les identifiants conformes sont insérés dans le prompt.
  const lines = unavailable
    .filter(({ toolId }) => toolId.length <= MAX_TOOL_ID_LENGTH && TOOL_ID_PATTERN.test(toolId))
    .map(
      ({ toolId, status }) =>
        `- ${toolId} : ${status === "linked" ? "indisponible" : REASON[status]}`,
    );
  if (lines.length === 0) return undefined;
  return [
    "Certains outils prévus pour toi ne sont pas disponibles dans cette session (ne tente pas de les appeler ; si la tâche en dépend, dis-le dans ton compte rendu) :",
    ...lines,
  ].join("\n");
}
