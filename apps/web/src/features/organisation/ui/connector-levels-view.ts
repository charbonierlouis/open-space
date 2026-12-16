import {
  CONNECTOR_LEVELS,
  connectorLevelOf,
  type ConnectorLevel,
  type ConnectorLevels,
} from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { isUnrestrictedAgent } from "../domain/agent";
import { LEVEL_NAMES, type CapabilityLevels } from "../domain/tool-policy";
import type { ToolRef } from "../domain/tool";
import { isDirty as capabilitiesDirty } from "./agent-levels-view";

// Modèle de vue du réglage des niveaux par connecteur depuis la fiche d'un agent (#207) : une ligne
// par connecteur de l'entreprise. Le choix « par défaut » (aucun réglage) accorde la lecture seule
// annotée par le serveur (`effectiveConnectorLevel`) ; les trois autres sont les niveaux du shared
// kernel. Pur, sans React.

/** Aucun réglage : l'outil annoté lecture seule passe, les autres sont demandés. */
export type ConnectorChoice = ConnectorLevel | "default";

export const DEFAULT_CONNECTOR_LABEL = "Automatique pour la lecture seule";

export interface ConnectorChoiceOption {
  readonly value: ConnectorChoice;
  readonly label: string;
}

export interface ConnectorRow {
  readonly id: string;
  readonly name: string;
  readonly choice: ConnectorChoice;
}

/** Choix proposés pour chaque connecteur : le défaut, puis Jamais / Vous demande avant / Automatique. */
export const connectorChoiceOptions = (): ConnectorChoiceOption[] => [
  { value: "default", label: DEFAULT_CONNECTOR_LABEL },
  ...CONNECTOR_LEVELS.map((level) => ({ value: level, label: LEVEL_NAMES[level] })),
];

const connectorsOf = (tools: readonly ToolRef[]): ToolRef[] =>
  tools.filter((tool) => tool.kind === "connector");

/** Une ligne par connecteur de l'entreprise (ni plugin ni navigateur), avec le choix du brouillon. */
export const connectorRows = (tools: readonly ToolRef[], draft: ConnectorLevels): ConnectorRow[] =>
  connectorsOf(tools).map((tool) => ({
    id: tool.id,
    name: tool.name,
    choice: connectorLevelOf(draft, tool.id) ?? "default",
  }));

/** Règle un connecteur ; « par défaut » retire son réglage. */
export function withConnectorChoice(
  draft: ConnectorLevels,
  id: string,
  choice: ConnectorChoice,
): ConnectorLevels {
  const rest = Object.fromEntries(Object.entries(draft).filter(([key]) => key !== id));
  return choice === "default" ? rest : { ...rest, [id]: choice };
}

/** Le brouillon diffère-t-il des niveaux enregistrés, pour les connecteurs actuels de l'entreprise ? */
export function isConnectorsDirty(
  saved: ConnectorLevels | undefined,
  draft: ConnectorLevels,
  tools: readonly ToolRef[],
): boolean {
  return connectorsOf(tools).some(
    (tool) => connectorLevelOf(saved, tool.id) !== connectorLevelOf(draft, tool.id),
  );
}

/** Ce qui est enregistré : les niveaux réglés des connecteurs actuels (un connecteur retiré s'oublie). */
export function connectorLevelsToSave(
  draft: ConnectorLevels,
  tools: readonly ToolRef[],
): ConnectorLevels {
  const levels: Record<string, ConnectorLevel> = {};
  for (const tool of connectorsOf(tools)) {
    const level = connectorLevelOf(draft, tool.id);
    if (level !== undefined) levels[tool.id] = level;
  }
  return levels;
}

/**
 * L'agent a été relu : un connecteur que l'utilisateur n'a pas touché (égal à `base`) prend la valeur
 * relue ; un connecteur touché garde la saisie.
 */
export function rebaseConnectorLevels(
  base: ConnectorLevels | undefined,
  draft: ConnectorLevels,
  fresh: ConnectorLevels | undefined,
  tools: readonly ToolRef[],
): ConnectorLevels {
  let result = draft;
  for (const tool of connectorsOf(tools)) {
    const untouched = connectorLevelOf(draft, tool.id) === connectorLevelOf(base, tool.id);
    if (untouched) {
      result = withConnectorChoice(result, tool.id, connectorLevelOf(fresh, tool.id) ?? "default");
    }
  }
  return result;
}

/** Ce que « Enregistrer » envoie à l'API (#207). */
export interface PermissionChange {
  readonly levels?: CapabilityLevels;
  readonly connectorLevels?: ConnectorLevels;
}

/**
 * Ce qu'il y a à enregistrer, ou `null` si rien n'a changé. Les capacités ne partent que pour un agent
 * restreint (un agent non restreint n'en a pas de réglables) ; les connecteurs partent dès qu'un
 * niveau diffère, `{}` revenant au défaut partout.
 */
export function permissionChange(
  agent: Agent,
  draft: CapabilityLevels,
  connectorDraft: ConnectorLevels,
  tools: readonly ToolRef[],
): PermissionChange | null {
  const levelsChanged = !isUnrestrictedAgent(agent) && capabilitiesDirty(agent, draft);
  const connectorsChanged = isConnectorsDirty(agent.connectorLevels, connectorDraft, tools);
  if (!levelsChanged && !connectorsChanged) return null;
  return {
    ...(levelsChanged && { levels: draft }),
    ...(connectorsChanged && { connectorLevels: connectorLevelsToSave(connectorDraft, tools) }),
  };
}
