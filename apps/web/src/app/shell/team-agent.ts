/** Agent dont la fiche s'ouvre dans le tiroir « Équipe » ; `nonce` (croissant) est la clé du panneau. */
export interface TeamAgent {
  readonly id: string;
  readonly name: string;
  readonly nonce: number;
}

/**
 * Une ouverture de panneau par un bouton : l'agent ciblé n'est oublié que si la garde de la coque a
 * accepté la demande. Retenue (modifications en attente), il reste, donc la clé du panneau aussi :
 * le panneau n'est pas remonté et la saisie de la fiche n'est pas perdue.
 */
export const afterOpenRequest = (current: TeamAgent | null, accepted: boolean): TeamAgent | null =>
  accepted ? null : current;

/** Clic sur le poste d'un agent dans la scène : avertir si la fiche ouverte a des modifications, sinon cibler l'agent. */
export function requestFromScene(
  current: TeamAgent | null,
  agent: { id: string; name: string },
  pendingChanges: boolean,
): { type: "warn" } | { type: "open"; agent: TeamAgent } {
  if (pendingChanges) return { type: "warn" };
  return { type: "open", agent: { ...agent, nonce: (current?.nonce ?? 0) + 1 } };
}

/**
 * L'agent que le panneau d'équipe affiche réellement : la fiche ou la confirmation de renvoi d'un agent
 * qui existe encore ; la liste, ou un agent disparu, n'en affiche aucun. Vaut aussi bien pour un agent
 * ouvert depuis la scène que depuis la liste.
 */
export function shownAgentId(
  screen: { readonly screen: "list" | "sheet" | "dismiss"; readonly agentId: string | null },
  agents: readonly { readonly id: string }[],
): string | null {
  if (screen.screen === "list" || screen.agentId === null) return null;
  return agents.some((agent) => agent.id === screen.agentId) ? screen.agentId : null;
}

/** Agent mis en évidence dans la scène : celui que le panneau affiche, tant que le tiroir est ouvert. */
export const sceneSelection = (shown: string | null, drawerOpen: boolean): string | null =>
  drawerOpen ? shown : null;
