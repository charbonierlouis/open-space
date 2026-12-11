import {
  AGENT_CAPABILITIES,
  CAPABILITY_TOOLS,
  REQUESTABLE_TOOLS_PROTOCOL_VERSION,
  type AgentCapability,
} from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { isCeoAgent } from "../domain/ceo";

// Modèle de vue des permissions d'un agent (#69) : pour chaque capacité, un état dit en toutes
// lettres (jamais par la couleur seule). Les règles (quel outil relève de quelle capacité) sont celles
// du shared kernel.

export type PermissionStatus = "Automatique" | "Vous demande avant" | "Jamais";

export interface PermissionRow {
  readonly capability: AgentCapability;
  readonly label: string;
  readonly status: PermissionStatus;
}

export interface AgentPermissionsView {
  readonly rows: readonly PermissionRow[];
  /** Avertissement propre à l'agent ; `null` s'il n'y en a pas. */
  readonly notice: string | null;
}

const LABELS: Readonly<Record<AgentCapability, string>> = {
  read: "Lire vos fichiers",
  edit: "Modifier des fichiers",
  web: "Consulter des sites web",
  commands: "Lancer des commandes",
};

export const UNRESTRICTED_AGENT_NOTICE =
  "Cet agent a été embauché avant les permissions : ses actions ne sont pas restreintes, il vous demande avant toute action autre que la lecture. Embauchez-le de nouveau depuis la boutique pour lui retirer ce que vous ne souhaitez pas lui laisser faire.";

export const OUTDATED_ASSISTANT_NOTICE =
  "Votre assistant n'est pas à jour : Open Space refuse lui-même ce qui est interdit, mais mettez à jour l'assistant pour que le refus se fasse à la source.";

function statusOf(agent: Agent, capability: AgentCapability): PermissionStatus {
  const tools: readonly string[] = CAPABILITY_TOOLS[capability];
  const some = (list: readonly string[]) => tools.some((tool) => list.includes(tool));
  if (some(agent.allowedTools)) return "Automatique";
  if (capability === "read" && agent.toolApproval === "auto_read_only") return "Automatique";
  return some(agent.requestableTools ?? []) ? "Vous demande avant" : "Jamais";
}

/**
 * Permissions de l'agent : une ligne par capacité. Un agent sans liste d'outils à demander (créé avant
 * #69) n'a pas de restriction : aucune ligne « Jamais » qu'on ne pourrait pas tenir, seulement un
 * avertissement. Le CEO n'a pas de fiche de permissions.
 */
export function agentPermissions(agent: Agent): AgentPermissionsView | null {
  if (isCeoAgent(agent)) return null;
  if (agent.requestableTools === undefined) return { rows: [], notice: UNRESTRICTED_AGENT_NOTICE };
  return {
    notice: null,
    rows: AGENT_CAPABILITIES.map((capability) => ({
      capability,
      label: LABELS[capability],
      status: statusOf(agent, capability),
    })),
  };
}

/** L'assistant connecté refuse-t-il lui-même les outils interdits ? Inconnu : oui (pas d'alarme sans raison). */
export function assistantRestrictsAtSource(negotiatedVersion: number | null): boolean {
  return negotiatedVersion === null || negotiatedVersion >= REQUESTABLE_TOOLS_PROTOCOL_VERSION;
}
