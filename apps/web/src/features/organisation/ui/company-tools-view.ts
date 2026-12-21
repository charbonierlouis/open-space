import type { CompanyApiFailure } from "../application/company-api";
import { BROWSER_TOOL_ID, type ToolRef } from "../domain/tool";
import type { ToolLinkReport } from "../domain/tool-link";
import { toolInitial } from "./tool-access-view";
import { toolLinkView, type ToolLinkView } from "./tool-link-view";

// Modèle de vue des outils de l'entreprise (#118) : plugins et navigateur (avec leur état).
// Pas de logos de services : une pastille à initiale et le nom en texte.

export const TOOLS_TEXT = {
  credentials: "Vos identifiants restent sur votre ordinateur.",
  pluginWarning:
    "Un plugin peut exécuter du code sur votre ordinateur : n'ajoutez que des plugins de confiance.",
} as const;

/**
 * Liaison des outils à l'ordinateur (#117), telle que le bridge la rapporte : `bridgeLinked` dit si
 * l'ordinateur est relié, `reports` donne le dernier état connu de chaque outil (par identifiant).
 */
export interface ToolLinks {
  readonly bridgeLinked: boolean;
  readonly reports: Readonly<Record<string, ToolLinkReport>>;
}

export interface PluginRowView {
  readonly id: string;
  readonly name: string;
  readonly initial: string;
  readonly on: true;
  readonly target: string;
  readonly status: ToolLinkView | null;
}

/**
 * Outils de l'entreprise : plugins et navigateur. Les connecteurs ne sont plus des outils de l'entreprise
 * (#290) : ils viennent de Claude Code (voir `claude-connectors-view`).
 */
export interface CompanyToolsView {
  readonly plugins: readonly PluginRowView[];
  readonly browser: { readonly on: boolean; readonly status: ToolLinkView | null };
}

export function companyToolsView(input: {
  tools: readonly ToolRef[];
  links?: ToolLinks;
}): CompanyToolsView {
  const { tools, links } = input;
  const statusOf = (tool: ToolRef): ToolLinkView | null =>
    links
      ? toolLinkView(tool, { bridgeLinked: links.bridgeLinked, report: links.reports[tool.id] })
      : null;
  const ids = new Set(tools.map((tool) => tool.id));
  const browserTool = tools.find((tool) => tool.id === BROWSER_TOOL_ID);
  return {
    plugins: tools
      .filter((tool) => tool.kind === "plugin")
      .map((tool) => ({
        id: tool.id,
        name: tool.name,
        initial: toolInitial(tool.name),
        on: true,
        target: tool.path ?? "",
        status: statusOf(tool),
      })),
    browser: {
      on: ids.has(BROWSER_TOOL_ID),
      status: browserTool ? statusOf(browserTool) : null,
    },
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

/** Refus affichable : message, et champ du formulaire visé quand le serveur l'indique. */
export interface ToolFailureView {
  readonly message: string;
  readonly field?: string;
}

export function toolFailureView(failure: CompanyApiFailure): ToolFailureView {
  const message = describeToolsFailure(failure);
  return failure.kind === "rejected" && failure.field
    ? { message, field: failure.field }
    : { message };
}

/** Message rendu sur le champ visé s'il est connu du formulaire, sinon sur le formulaire. */
export function formErrorsOfFailure(
  failure: ToolFailureView,
  knownFields: readonly string[],
): Record<string, string> {
  return failure.field && knownFields.includes(failure.field)
    ? { [failure.field]: failure.message }
    : { form: failure.message };
}

/** Confirmation en ligne avant de retirer un outil déjà enregistré. */
export function removalPrompt(name: string): string {
  return `Retirer ${name} ? Les bureaux et agents qui le choisissaient le perdront.`;
}

export type AccessSaveOutcome =
  { readonly status: "saved" } | { readonly status: "failed"; readonly message: string };

/**
 * Issue de l'enregistrement des outils d'un bureau (construit) ou d'un agent (embauché) : en cas
 * d'échec, le message précise que l'élément existe quand même et où régler ses outils. Sert aussi au
 * réessai : un nouvel échec redonne le même message.
 */
export function accessSaveOutcome(
  level: "office" | "agent",
  subjectName: string,
  result: { readonly ok: true } | { readonly ok: false; readonly error: CompanyApiFailure },
): AccessSaveOutcome {
  if (result.ok) return { status: "saved" };
  const reason = describeToolsFailure(result.error);
  const message =
    level === "office"
      ? `Le bureau est construit, mais ses outils n'ont pas été enregistrés : ${reason} Réglez-les dans « Mes bureaux ».`
      : `${subjectName} est embauché(e), mais ses outils n'ont pas été enregistrés : ${reason} Réglez-les dans sa fiche.`;
  return { status: "failed", message };
}

/** Section outils remplacée par cette note quand les outils de l'entreprise n'ont pas pu être chargés. */
export function toolsUnavailableNote(level: "office" | "agent"): string {
  return level === "office"
    ? "Outils indisponibles : le bureau aura tous ceux de l'entreprise."
    : "Outils indisponibles : l'agent aura tous ceux de son bureau.";
}

export const LINK_FAILED = "Impossible de joindre le bridge : vérifiez qu'il est lancé et relié.";
