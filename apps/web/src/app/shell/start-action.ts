import type { OrganisationState } from "@/features/organisation/application/organisation-session";
import type { PanelAction } from "./open-panel";

export interface StartAction {
  label: string;
  action: PanelAction;
}

/**
 * Bouton final du guide de connexion : une fois relié, sans agent dans l'équipe on ouvre la Boutique
 * pour embaucher ; sinon (ou tant que l'équipe n'est pas connue) on ferme simplement le guide.
 */
export function startAction(
  organisation: Pick<OrganisationState, "status" | "agentsByOffice">,
): StartAction {
  const teamIsEmpty =
    organisation.status === "ready" &&
    Object.values(organisation.agentsByOffice).every((agents) => agents.length === 0);
  return teamIsEmpty
    ? { label: "Embaucher mon équipe", action: { type: "open", panel: "shop" } }
    : { label: "Commencer", action: { type: "close" } };
}
