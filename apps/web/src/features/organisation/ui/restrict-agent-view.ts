import { AGENT_CAPABILITIES, type AgentCapability } from "@open-space/shared/domain";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import type { Agent } from "../domain/agent";
import { toolPolicyFor } from "../domain/tool-policy";
import {
  agentPermissions,
  type PermissionRow,
  type PermissionStatus,
} from "./agent-permissions-view";
import { agentGoneMessage } from "./agent-sheet-view";
import { NOT_READY_MESSAGE } from "./office-errors-view";

// Modèle de vue de « Restreindre » un agent embauché avant les permissions (#185). Les libellés des
// capacités et les états (« Automatique », « Vous demande avant », « Jamais ») sont ceux de la fiche
// (`agentPermissions`) : une seule table, aucun libellé dupliqué. Pur, sans React.

/** Pré-coché : la lecture seule, le choix prudent. */
export const DEFAULT_RESTRICTION: readonly AgentCapability[] = ["read"];

/** Une capacité cochable, avec l'état qu'elle donnerait à l'agent, dit en texte. */
export interface RestrictionRow {
  readonly capability: AgentCapability;
  readonly label: string;
  readonly checked: boolean;
  readonly status: PermissionStatus;
}

export const restrictActionLabel = (name: string): string => `Restreindre ${name}`;

/** Coche ou décoche une capacité ; le résultat suit l'ordre d'affichage. */
export function toggleCapability(
  selected: readonly AgentCapability[],
  capability: AgentCapability,
): AgentCapability[] {
  const next = selected.includes(capability)
    ? selected.filter((known) => known !== capability)
    : [...selected, capability];
  return AGENT_CAPABILITIES.filter((known) => next.includes(known));
}

/** Une ligne par capacité : l'état est celui que prendrait l'agent avec cette sélection (règle du domaine). */
export function restrictionRows(
  agent: Agent,
  selected: readonly AgentCapability[],
): RestrictionRow[] {
  const preview = agentPermissions({ ...agent, ...toolPolicyFor(selected) });
  const rows: readonly PermissionRow[] = preview?.rows ?? [];
  return rows.map((row) => ({ ...row, checked: selected.includes(row.capability) }));
}

export interface RestrictionConfirmation {
  readonly title: string;
  readonly consequences: readonly string[];
}

/** Ce qu'on dit avant d'appliquer : définitif, et applicable tout de suite. */
export function restrictionConfirmation(name: string): RestrictionConfirmation {
  return {
    title: `${restrictActionLabel(name)} ?`,
    consequences: [
      "Cette restriction est définitive : elle ne pourra pas être annulée depuis l'application.",
      "S'applique tout de suite : ses prochaines demandes d'autorisation sont refusées d'office si elles sortent de ce choix.",
    ],
  };
}

/** Forme neutre : le participe ne s'accorde avec aucun prénom. */
export const restrictedMessage = (name: string): string =>
  `Les permissions de ${name} sont maintenant restreintes.`;

/** Pourquoi « Continuer » est indisponible ; `null` : on peut continuer (comme à l'embauche, au moins une capacité). */
export function continueBlockedReason(selected: readonly AgentCapability[]): string | null {
  return selected.length === 0 ? "Cochez au moins une capacité pour continuer." : null;
}

/** Le refus affiché en texte, avec ce qu'il faut en comprendre. */
export function describeRestrictFailure(failure: AgentChangeFailure, name: string): string {
  switch (failure.kind) {
    case "invalid":
      return Object.values(failure.errors).join(" ");
    case "unavailable":
      return "Le serveur n'a pas répondu : la restriction a peut-être été appliquée (la liste a été relue).";
    case "not_ready":
      return NOT_READY_MESSAGE;
    case "rejected":
      switch (failure.code) {
        case "agent_already_restricted":
          return `Les permissions de ${name} ont déjà été restreintes (par exemple depuis un autre onglet) : voici ce que ${name} peut faire.`;
        case "ceo_locked":
          return "Le CEO est un agent système : ses permissions ne peuvent pas être modifiées.";
        case "not_found":
          return agentGoneMessage(name);
        default:
          return failure.message;
      }
  }
}
