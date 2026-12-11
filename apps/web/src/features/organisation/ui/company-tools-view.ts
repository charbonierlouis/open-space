import type { CompanyApiFailure } from "../application/company-api";
import type { ConnectOutcome } from "../application/connect-featured-connector";
import { FEATURED_CONNECTORS, featuredConnectorId } from "../domain/catalogue/featured-connectors";
import { BROWSER_TOOL_ID, type ToolRef } from "../domain/tool";
import type { ToolLinkReport } from "../domain/tool-link";
import { oauthUpdateNotice } from "./connector-form-view";
import { toolInitial } from "./tool-access-view";
import { toolLinkView, type ToolLinkView } from "./tool-link-view";

// Modèle de vue des outils de l'entreprise (#118) : connecteurs (avec leur état), plugins et navigateur.
// Pas de logos de services : une pastille à initiale et le nom en texte.

export const TOOLS_TEXT = {
  credentials: "Vos identifiants restent sur votre ordinateur.",
  trust: "N'ajoutez que des connecteurs de confiance.",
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

export interface ConnectorRowView {
  readonly id: string;
  readonly name: string;
  readonly initial: string;
  readonly on: true;
  /** Statut de liaison ; `null` quand aucune liaison n'est fournie (création de l'entreprise). */
  readonly status: ToolLinkView | null;
  /** Adresse du serveur ou commande locale. */
  readonly target: string;
}

/** État d'une ligne de connecteur proposé (#193). */
export type FeaturedState =
  | "available"
  | "connecting"
  | "connected"
  | "failed"
  | "offline"
  | "update-bridge"
  | "pending-creation"
  | "checking";

export interface FeaturedAction {
  readonly kind: "connect" | "retry" | "update-bridge";
  readonly label: string;
  /** Nom lu par un lecteur d'écran (le bouton nomme le connecteur). */
  readonly accessibleLabel: string;
  readonly disabled: boolean;
}

export interface FeaturedRowView {
  readonly key: string;
  /** Identifiant de l'outil une fois ajouté. */
  readonly id: string;
  readonly name: string;
  readonly initial: string;
  readonly description: string | null;
  readonly state: FeaturedState;
  /** Texte d'état annoncé dans la région `role="status"` ; `null` pour « disponible ». */
  readonly statusText: string | null;
  readonly tone: "ok" | "warning" | "error" | "neutral";
  /** Le seul bouton d'état de la ligne, ou `null`. */
  readonly action: FeaturedAction | null;
  /** « Retirer » est proposé (le connecteur est dans l'entreprise). */
  readonly canRemove: boolean;
}

export interface PluginRowView {
  readonly id: string;
  readonly name: string;
  readonly initial: string;
  readonly on: true;
  readonly target: string;
  readonly status: ToolLinkView | null;
}

export interface CompanyToolsView {
  readonly connectors: readonly ConnectorRowView[];
  /** Connecteurs proposés, dans l'ordre du catalogue ; les autres sont dans `connectors`. */
  readonly featured: readonly FeaturedRowView[];
  readonly plugins: readonly PluginRowView[];
  readonly browser: { readonly on: boolean; readonly status: ToolLinkView | null };
}

function connectorTarget(tool: ToolRef): string {
  return tool.transport === "stdio" ? `Commande locale : ${tool.command ?? ""}` : (tool.url ?? "");
}

const CONNECTING_STATUSES = new Set(["awaiting_local_approval", "connecting"]);
const FAILED_STATUSES = new Set(["changed", "expired", "unreachable", "invalid", "unsupported"]);
const CONNECT = "Connecter";
const ACCESSIBLE_VERB = {
  connect: "Connecter",
  retry: "Réessayer",
  "update-bridge": "Mettre à jour l'assistant pour connecter",
} as const;

function featuredRowView(
  connector: (typeof FEATURED_CONNECTORS)[number],
  tool: ToolRef | undefined,
  links: ToolLinks | undefined,
  bridgeVersion: number | null,
): FeaturedRowView {
  const id = featuredConnectorId(connector);
  const base = {
    key: id,
    id,
    name: connector.name,
    initial: toolInitial(connector.name),
    description: connector.description ?? null,
    canRemove: tool !== undefined,
  };
  const action = (
    kind: FeaturedAction["kind"],
    label: string,
    disabled = false,
  ): FeaturedAction => ({
    kind,
    label,
    accessibleLabel: `${ACCESSIBLE_VERB[kind]} ${connector.name}`,
    disabled,
  });
  const row = (
    state: FeaturedState,
    statusText: string | null,
    tone: FeaturedRowView["tone"],
    act: FeaturedAction | null,
  ): FeaturedRowView => ({ ...base, state, statusText, tone, action: act });

  // Création de l'entreprise : aucune liaison, le connecteur attend la création.
  if (!links) {
    return tool
      ? row("pending-creation", "À connecter après la création", "neutral", null)
      : row("available", null, "neutral", action("connect", CONNECT));
  }
  if (!links.bridgeLinked) {
    return row("offline", "Reliez d'abord votre ordinateur", "neutral", null);
  }
  const report = tool ? links.reports[tool.id] : undefined;
  if (report?.status === "linked") return row("connected", "Connecté", "ok", null);
  const notice = oauthUpdateNotice("sign-in", bridgeVersion);
  if (notice) {
    return row(
      "update-bridge",
      notice.text,
      "warning",
      notice.action ? action("update-bridge", "Mettre à jour") : null,
    );
  }
  if (!tool) return row("available", null, "neutral", action("connect", CONNECT));
  if (!report)
    return row("checking", "Vérification…", "neutral", action("connect", "Vérification…", true));
  const view = toolLinkView(tool, { bridgeLinked: true, report });
  // « Lancez le bridge dans un terminal » : la demande n'a pas pu s'afficher, on peut réessayer.
  if (CONNECTING_STATUSES.has(report.status) && view.action === null) {
    return row(
      "connecting",
      `Connexion en cours… ${view.text}`,
      "warning",
      action("connect", "Connexion en cours…", true),
    );
  }
  if (FAILED_STATUSES.has(report.status) || CONNECTING_STATUSES.has(report.status)) {
    return row(
      "failed",
      report.message ? `Échec : ${report.message}` : "Échec",
      "error",
      action("retry", "Réessayer"),
    );
  }
  return row("available", null, "neutral", action("connect", CONNECT));
}

export function companyToolsView(input: {
  tools: readonly ToolRef[];
  links?: ToolLinks;
  /** Version du protocole négociée avec le bridge, `null` si inconnue. */
  bridgeVersion?: number | null;
}): CompanyToolsView {
  const { tools, links, bridgeVersion = null } = input;
  const statusOf = (tool: ToolRef): ToolLinkView | null =>
    links
      ? toolLinkView(tool, { bridgeLinked: links.bridgeLinked, report: links.reports[tool.id] })
      : null;
  const ids = new Set(tools.map((tool) => tool.id));
  const featuredIds = new Set(FEATURED_CONNECTORS.map(featuredConnectorId));
  const browserTool = tools.find((tool) => tool.id === BROWSER_TOOL_ID);
  return {
    connectors: tools
      .filter((tool) => tool.kind === "connector" && !featuredIds.has(tool.id))
      .map((tool) => ({
        id: tool.id,
        name: tool.name,
        initial: toolInitial(tool.name),
        on: true,
        status: statusOf(tool),
        target: connectorTarget(tool),
      })),
    featured: FEATURED_CONNECTORS.map((connector) =>
      featuredRowView(
        connector,
        tools.find((tool) => tool.id === featuredConnectorId(connector)),
        links,
        bridgeVersion,
      ),
    ),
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

const LINK_FAILED = "Impossible de joindre le bridge : vérifiez qu'il est lancé et relié.";

/**
 * Message à afficher sur la ligne après « Connecter », `null` si tout est parti. À la création de
 * l'entreprise (`linkExpected` faux), la liaison attend la création : elle n'est pas une erreur.
 */
export function connectOutcomeMessage(outcome: ConnectOutcome, linkExpected = true): string | null {
  if (!outcome.ok) return describeToolsFailure(outcome.error);
  return outcome.linkRequested || !linkExpected ? null : LINK_FAILED;
}
