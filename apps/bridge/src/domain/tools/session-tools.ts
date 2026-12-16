import {
  type ConnectorLevel,
  type ConnectorLevels,
  connectorLevelOf,
  effectiveConnectorLevel,
  MAX_TOOL_ID_LENGTH,
  TOOL_ID_PATTERN,
  type ToolApprovalPolicy,
  type ToolLinkStatus,
} from "@open-space/shared/domain";
import type { ToolLinkReport } from "./link-status";

/** Préfixe des outils d'un serveur MCP : le moteur les nomme `mcp__<serveur>__<outil>`. */
const MCP_PREFIX = "mcp__";

/** Nom complet, tel que le voit l'agent et la garde d'outils. */
export const mcpToolName = (serverId: string, tool: string): string =>
  `${MCP_PREFIX}${serverId}__${tool}`;

/**
 * Identifiant de l'outil relié auquel appartient `toolName`, `undefined` sinon (outil du moteur,
 * serveur interne `open_space` du verdict, outil d'un serveur non relié).
 */
export function loadedToolOf(loadedIds: readonly string[], toolName: string): string | undefined {
  return loadedIds.find((id) => toolName.startsWith(mcpToolName(id, "")));
}

/**
 * Outil de connecteur exécuté sans demande : annoté lecture seule par le serveur relié ET politique
 * `auto_read_only`. Sinon : demande à l'utilisateur (hors `allowedTools`, traité ailleurs).
 */
export function isAutoApprovedConnectorTool(
  toolApproval: ToolApprovalPolicy,
  readOnlyTools: ReadonlySet<string>,
  toolName: string,
): boolean {
  return toolApproval === "auto_read_only" && readOnlyTools.has(toolName);
}

/**
 * Niveau appliqué à un outil `mcp__<id>__…` d'un connecteur relié de la session (#207), indépendant
 * de `toolApproval` et de `allowedTools` ; `undefined` si l'agent ne porte pas de niveaux (ancienne
 * règle) ou si l'outil n'appartient à aucun connecteur relié (serveur interne, navigateur, plugin).
 */
export function connectorToolLevel(
  connectorIds: readonly string[] | undefined,
  levels: ConnectorLevels | undefined,
  toolName: string,
  annotatedReadOnly: boolean,
): ConnectorLevel | undefined {
  if (levels === undefined || connectorIds === undefined) return undefined;
  const id = loadedToolOf(connectorIds, toolName);
  if (id === undefined) return undefined;
  return effectiveConnectorLevel(connectorLevelOf(levels, id), annotatedReadOnly);
}

const REASON: Record<Exclude<ToolLinkStatus, "linked">, string> = {
  unlinked: "non relié sur cet ordinateur",
  changed: "modifié depuis sa liaison (à relier de nouveau)",
  awaiting_local_approval: "en attente d'accord sur l'ordinateur",
  connecting: "connexion en cours dans le navigateur",
  expired: "clé refusée (à relier de nouveau)",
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
