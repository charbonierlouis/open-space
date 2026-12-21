import {
  AGENT_CAPABILITIES,
  type AgentCapability,
  type SkillLevels,
} from "@open-space/shared/domain";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import { isUnrestrictedAgent, type Agent } from "../domain/agent";
import {
  allowedLevelsFor,
  capabilityLevelsOf,
  hasAnyCapability,
  LEVEL_NAMES,
  type CapabilityLevel,
  type CapabilityLevels,
} from "../domain/tool-policy";
import { CAPABILITY_LABELS } from "./capability-labels";
import { agentGoneMessage } from "./agent-sheet-view";
import { NOT_READY_MESSAGE } from "./office-errors-view";
import { isSkillsDirty, skillLevelsToSave } from "./skill-levels-view";

// Modèle de vue du réglage des droits d'un agent restreint depuis sa fiche (#203). Les niveaux
// permis viennent du domaine (`allowedLevelsFor`) : aucune règle dupliquée. Pur, sans React.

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
  allowedLevelsFor(capability).map((level) => ({ level, label: LEVEL_NAMES[level] }));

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

const AUTO_WARNINGS: Readonly<Partial<Record<AgentCapability, (name: string) => string>>> = {
  edit: (name) => `${name} modifiera vos fichiers sans vous demander.`,
  commands: (name) =>
    `${name} lancera des commandes sans vous demander, avec tous vos droits, y compris hors du dossier du projet (une commande peut aussi modifier vos fichiers).`,
};

/** Un avertissement, rattaché à la capacité dont le sélecteur le provoque. */
export interface LevelWarning {
  readonly capability: AgentCapability;
  readonly message: string;
}

/**
 * Avertit d'un passage en « Automatique » de modifier / commandes (l'agent agira sans demander), et,
 * sans l'interdire, d'une lecture refusée alors que l'agent peut modifier.
 */
export function levelWarnings(agent: Agent, draft: CapabilityLevels): LevelWarning[] {
  const saved = capabilityLevelsOf(agent);
  const warnings: LevelWarning[] = AGENT_CAPABILITIES.flatMap((capability) => {
    const warn = AUTO_WARNINGS[capability];
    return warn && draft[capability] === "auto" && saved[capability] !== "auto"
      ? [{ capability, message: warn(agent.name) }]
      : [];
  });
  if (draft.read === "never" && draft.edit !== "never") {
    warnings.push({
      capability: "read",
      message: `Sans lecture, ${agent.name} risque de ne pas pouvoir modifier vos fichiers.`,
    });
  }
  return warnings;
}

/**
 * Le même agent a été relu (autre onglet, enregistrement) : les niveaux que l'utilisateur n'a pas
 * touchés (égaux à `base`) prennent la nouvelle valeur ; les niveaux touchés gardent la saisie.
 */
export function rebaseLevels(
  base: CapabilityLevels,
  draft: CapabilityLevels,
  agent: Agent,
): CapabilityLevels {
  const fresh = capabilityLevelsOf(agent);
  const pick = (capability: AgentCapability): CapabilityLevel =>
    draft[capability] === base[capability] ? fresh[capability] : draft[capability];
  return { read: pick("read"), edit: pick("edit"), web: pick("web"), commands: pick("commands") };
}

/** Pourquoi « Enregistrer » est indisponible ; `null` : on peut enregistrer. */
export function saveBlockedReason(draft: CapabilityLevels): string | null {
  return hasAnyCapability(draft) ? null : "Gardez au moins une capacité autre que « Jamais ».";
}

export const permissionsSavedMessage = (name: string): string =>
  `Les droits de ${name} sont enregistrés. La session en cours garde les siens ; les prochaines étapes et tâches utilisent les nouveaux.`;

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

/** Ce que « Enregistrer » envoie à l'API : capacités et/ou niveaux des skills (#203, #209). */
export interface PermissionChange {
  readonly levels?: CapabilityLevels;
  readonly skillLevels?: SkillLevels;
}

/**
 * Ce qu'il y a à enregistrer, ou `null` si rien n'a changé. Les capacités ne partent que pour un agent
 * restreint ; les skills partent dès qu'un niveau diffère (retrait compris). Depuis #290, plus aucun
 * niveau par connecteur : Claude Code porte les connecteurs.
 */
export function permissionChange(
  agent: Agent,
  draft: CapabilityLevels,
  skillDraft: SkillLevels = agent.skillLevels ?? {},
): PermissionChange | null {
  const levelsChanged = !isUnrestrictedAgent(agent) && isDirty(agent, draft);
  const skillsChanged = isSkillsDirty(agent.skillLevels, skillDraft);
  if (!levelsChanged && !skillsChanged) return null;
  return {
    ...(levelsChanged && { levels: draft }),
    ...(skillsChanged && { skillLevels: skillLevelsToSave(skillDraft) }),
  };
}
