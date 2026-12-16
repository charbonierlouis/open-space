import { AGENT_CAPABILITIES, type AgentCapability } from "@open-space/shared/domain";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import type { Agent } from "../domain/agent";
import {
  allowedLevelsFor,
  capabilityLevelsOf,
  type CapabilityLevel,
  type CapabilityLevels,
} from "../domain/tool-policy";
import { CAPABILITY_LABELS } from "./capability-labels";
import { agentGoneMessage } from "./agent-sheet-view";
import { NOT_READY_MESSAGE } from "./office-errors-view";

// Modèle de vue du réglage des droits d'un agent restreint depuis sa fiche (#203). Les niveaux
// permis viennent du domaine (`allowedLevelsFor`) : aucune règle dupliquée. Pur, sans React.

export const LEVEL_LABELS: Readonly<Record<CapabilityLevel, string>> = {
  never: "Jamais",
  ask: "Vous demande avant",
  auto: "Automatique",
};

export interface LevelOption {
  readonly level: CapabilityLevel;
  readonly label: string;
}

export interface LevelRow {
  readonly capability: AgentCapability;
  readonly label: string;
  readonly level: CapabilityLevel;
  readonly options: readonly LevelOption[];
}

/** Choix proposés pour une capacité (sans « Automatique » pour le web). */
export const levelOptions = (capability: AgentCapability): LevelOption[] =>
  allowedLevelsFor(capability).map((level) => ({ level, label: LEVEL_LABELS[level] }));

/** Une ligne par capacité, dans l'ordre d'affichage, avec le niveau du brouillon. */
export const levelRows = (levels: CapabilityLevels): LevelRow[] =>
  AGENT_CAPABILITIES.map((capability) => ({
    capability,
    label: CAPABILITY_LABELS[capability],
    level: levels[capability],
    options: levelOptions(capability),
  }));

export const withLevel = (
  levels: CapabilityLevels,
  capability: AgentCapability,
  level: CapabilityLevel,
): CapabilityLevels => ({ ...levels, [capability]: level });

/** Le brouillon diffère-t-il de ce que l'agent peut réellement faire ? */
export function isDirty(agent: Agent, draft: CapabilityLevels): boolean {
  const saved = capabilityLevelsOf(agent);
  return AGENT_CAPABILITIES.some((capability) => saved[capability] !== draft[capability]);
}

const AUTO_ACTIONS: Readonly<Partial<Record<AgentCapability, string>>> = {
  edit: "modifiera vos fichiers",
  commands: "lancera des commandes",
};

/** Avertit d'un passage en « Automatique » de modifier / commandes : l'agent agira sans demander. */
export function autoWarnings(agent: Agent, draft: CapabilityLevels): string[] {
  const saved = capabilityLevelsOf(agent);
  return AGENT_CAPABILITIES.flatMap((capability) => {
    const action = AUTO_ACTIONS[capability];
    return action && draft[capability] === "auto" && saved[capability] !== "auto"
      ? [`${agent.name} ${action} sans vous demander.`]
      : [];
  });
}

/** Pourquoi « Enregistrer » est indisponible ; `null` : on peut enregistrer. */
export function saveBlockedReason(draft: CapabilityLevels): string | null {
  return AGENT_CAPABILITIES.every((capability) => draft[capability] === "never")
    ? "Gardez au moins une capacité autre que « Jamais »."
    : null;
}

export const permissionsSavedMessage = (name: string): string =>
  `Les droits de ${name} sont enregistrés. Ils s'appliquent à sa prochaine tâche ; une tâche déjà lancée garde les siens.`;

/** Le refus affiché en texte. */
export function describeSetPermissionsFailure(failure: AgentChangeFailure, name: string): string {
  switch (failure.kind) {
    case "invalid":
      return Object.values(failure.errors).join(" ");
    case "unavailable":
      return "Le serveur n'a pas répondu : les droits ont peut-être été enregistrés (la liste a été relue).";
    case "not_ready":
      return NOT_READY_MESSAGE;
    case "rejected":
      switch (failure.code) {
        case "ceo_locked":
          return "Le CEO est un agent système : ses permissions ne peuvent pas être modifiées.";
        case "agent_not_restricted":
          return `${name} n'est pas encore restreint : utilisez d'abord « Restreindre ».`;
        case "not_found":
          return agentGoneMessage(name);
        default:
          return failure.message;
      }
  }
}
