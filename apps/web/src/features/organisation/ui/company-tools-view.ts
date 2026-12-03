import type { CompanyApiFailure } from "../application/company-api";
import { BROWSER_TOOL_ID, slugifyToolName, type ToolRef } from "../domain/tool";
import { toolInitial } from "./tool-access-view";

// Modèle de vue des outils de l'entreprise (#118) : connecteurs (avec leur état), plugins et navigateur.
// Pas de logos de services : une pastille à initiale et le nom en texte.

export const TOOLS_TEXT = {
  credentials: "Vos identifiants restent sur votre ordinateur.",
  trust: "N'ajoutez que des connecteurs de confiance.",
  pluginWarning:
    "Un plugin peut exécuter du code sur votre ordinateur : n'ajoutez que des plugins de confiance.",
  browserNote: "Le navigateur n'est pas encore utilisable : il le sera dans une prochaine version.",
} as const;

/** Connecteur courant proposé à l'ajout. `url` : adresse MCP publique connue ; sinon elle reste à saisir. */
export interface ConnectorSuggestion {
  readonly name: string;
  readonly url?: string;
}

/**
 * Connecteurs courants. Seules les adresses publiques dont on est sûr sont pré-remplies ; pour les
 * autres (Google Drive, Slack), l'adresse du serveur MCP reste à saisir.
 */
export const CONNECTOR_SUGGESTIONS: readonly ConnectorSuggestion[] = [
  { name: "GitHub", url: "https://api.githubcopilot.com/mcp/" },
  { name: "Notion", url: "https://mcp.notion.com/mcp" },
  { name: "Google Drive" },
  { name: "Slack" },
  { name: "Linear", url: "https://mcp.linear.app/mcp" },
];

/** État de connexion de chaque connecteur, tel que le bridge le fournira (#117) ; absent = pas relié. */
export type ConnectionStates = Readonly<Record<string, "linked" | "to-link">>;

export interface ConnectorStatus {
  readonly linked: boolean;
  readonly label: string;
  readonly detail: string | null;
  /** Texte complet, lu tel quel (« À relier : connexion demandée au premier usage »). */
  readonly text: string;
}

/** Tant que le bridge n'a rien fourni (#117), tout connecteur est « À relier ». */
export function connectorStatus(tool: ToolRef, states?: ConnectionStates): ConnectorStatus {
  if (states?.[tool.id] === "linked") {
    return { linked: true, label: "Relié", detail: null, text: "Relié" };
  }
  const detail = "connexion demandée au premier usage";
  return { linked: false, label: "À relier", detail, text: `À relier : ${detail}` };
}

export interface ConnectorRowView {
  readonly id: string;
  readonly name: string;
  readonly initial: string;
  readonly on: true;
  readonly status: ConnectorStatus;
  /** Adresse du serveur ou commande locale. */
  readonly target: string;
}

export interface SuggestionRowView {
  readonly key: string;
  readonly name: string;
  readonly initial: string;
  readonly on: false;
  readonly url?: string;
}

export interface PluginRowView {
  readonly id: string;
  readonly name: string;
  readonly initial: string;
  readonly on: true;
  readonly target: string;
}

export interface CompanyToolsView {
  readonly connectors: readonly ConnectorRowView[];
  readonly suggestions: readonly SuggestionRowView[];
  readonly plugins: readonly PluginRowView[];
  readonly browser: { readonly on: boolean; readonly note: string };
}

function connectorTarget(tool: ToolRef): string {
  return tool.transport === "stdio" ? `Commande locale : ${tool.command ?? ""}` : (tool.url ?? "");
}

export function companyToolsView(input: {
  tools: readonly ToolRef[];
  states?: ConnectionStates;
}): CompanyToolsView {
  const { tools, states } = input;
  const ids = new Set(tools.map((tool) => tool.id));
  return {
    connectors: tools
      .filter((tool) => tool.kind === "connector")
      .map((tool) => ({
        id: tool.id,
        name: tool.name,
        initial: toolInitial(tool.name),
        on: true,
        status: connectorStatus(tool, states),
        target: connectorTarget(tool),
      })),
    suggestions: CONNECTOR_SUGGESTIONS.filter(
      (suggestion) => !ids.has(slugifyToolName(suggestion.name)),
    ).map((suggestion) => ({
      key: slugifyToolName(suggestion.name),
      name: suggestion.name,
      initial: toolInitial(suggestion.name),
      on: false,
      ...(suggestion.url !== undefined && { url: suggestion.url }),
    })),
    plugins: tools
      .filter((tool) => tool.kind === "plugin")
      .map((tool) => ({
        id: tool.id,
        name: tool.name,
        initial: toolInitial(tool.name),
        on: true,
        target: tool.path ?? "",
      })),
    browser: { on: ids.has(BROWSER_TOOL_ID), note: TOOLS_TEXT.browserNote },
  };
}

/** Refus ou panne de l'API des outils, en français clair. */
export function describeToolsFailure(failure: CompanyApiFailure): string {
  switch (failure.kind) {
    case "rejected":
      return failure.message;
    case "unauthenticated":
      return "Votre session a expiré : reconnectez-vous.";
    case "unavailable":
      return "Les outils ne sont pas disponibles pour le moment. Réessayez.";
  }
}
