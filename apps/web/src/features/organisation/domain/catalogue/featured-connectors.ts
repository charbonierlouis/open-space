import type { ConnectorDraftInput } from "../claude-connector-draft";
import { slugifyToolName } from "../tool";

/**
 * Connecteurs courants (#193) qui PRÉREMPLISSENT le formulaire « Ajouter un connecteur » (#290 : l'ajout
 * passe par Claude Code, après accord sur l'ordinateur). Donnée pure : changer la liste, c'est modifier
 * ce seul fichier. `url` est obligatoire ; chaque entrée est validée par `createClaudeConnectorDraft`
 * (https, aucun secret).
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

/** Nom du serveur dans Claude Code pour ce connecteur : le slug de son nom affiché. */
export const featuredConnectorName = (connector: Pick<FeaturedConnector, "name">): string =>
  slugifyToolName(connector.name);

/** Saisie du formulaire d'un connecteur courant : distant, sans aucun secret. */
export function featuredConnectorDraft(
  connector: Pick<FeaturedConnector, "name" | "url">,
): ConnectorDraftInput {
  return { name: featuredConnectorName(connector), transport: "http", url: connector.url };
}
