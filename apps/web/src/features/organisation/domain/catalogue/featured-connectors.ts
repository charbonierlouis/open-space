import { slugifyToolName, type ToolDraft, type ToolRef } from "../tool";

/**
 * Connecteurs proposés à l'ajout en un clic (#193). Donnée pure : changer la liste, c'est modifier
 * ce seul fichier. `url` est obligatoire ; chaque entrée est validée par `createTool` (https, aucun secret).
 */
export interface FeaturedConnector {
  readonly name: string;
  /** Adresse publique du connecteur (https). */
  readonly url: string;
  /** Une phrase, affichée sous le nom. */
  readonly description?: string;
}

export const FEATURED_CONNECTORS: readonly FeaturedConnector[] = [
  {
    name: "Slack",
    url: "https://mcp.slack.com/mcp",
    description: "Lire et écrire dans vos canaux et vos conversations.",
  },
  {
    name: "Jira",
    url: "https://mcp.atlassian.com/v1/mcp",
    description: "Consulter et suivre vos tickets et vos projets.",
  },
  {
    name: "GitHub",
    url: "https://api.githubcopilot.com/mcp/",
    description: "Parcourir vos dépôts, vos tickets et vos demandes de fusion.",
  },
  {
    name: "GitLab",
    url: "https://gitlab.com/api/v4/mcp",
    description: "Parcourir vos projets, vos tickets et vos demandes de fusion.",
  },
];

/** Identifiant de l'outil créé pour ce connecteur (le même que celui d'`addTool`). */
export const featuredConnectorId = (connector: Pick<FeaturedConnector, "name">): string =>
  slugifyToolName(connector.name);

/** Brouillon d'outil d'un connecteur proposé : distant, sans aucun secret. */
export function featuredConnectorDraft(
  connector: Pick<FeaturedConnector, "name" | "url">,
): ToolDraft {
  return { kind: "connector", name: connector.name, transport: "http", url: connector.url };
}

/** Cet outil est-il bien ce connecteur proposé ? Même type, même transport, même adresse (pas seulement le même nom). */
export function isFeaturedTool(tool: ToolRef, connector: Pick<FeaturedConnector, "url">): boolean {
  return tool.kind === "connector" && tool.transport === "http" && tool.url === connector.url;
}

/** Le connecteur proposé que cet outil représente, s'il y en a un. */
export const featuredConnectorOf = (tool: ToolRef): FeaturedConnector | undefined =>
  FEATURED_CONNECTORS.find((connector) => isFeaturedTool(tool, connector));
