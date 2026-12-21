import {
  canLogInClaudeConnector,
  type ClaudeConnector,
  type ClaudeConnectorStatus,
  type ClaudeConnectorTrustFailureReason,
} from "@open-space/shared/domain";
import type { ConnectorLinkFailure } from "../application/claude-connectors-bridge";
import type { ConnectorNotice, ConnectorsState } from "../application/claude-connectors-state";
import { createClaudeConnectorDraft } from "../domain/claude-connector-draft";
import type { ConnectorDraftInput } from "../domain/claude-connector-draft";

// Modèle de vue des connecteurs de Claude Code (#290). Les connecteurs ne sont pas ceux d'Open
// Space : le bridge les lit dans Claude Code. Les noms, adresses et programmes sont des valeurs NON
// fiables, rendues telles quelles en texte (jamais en HTML). Aucun secret n'est saisi ici.

export const CONNECTORS_TEXT = {
  heading: "Connecteurs",
  intro: "Les connecteurs viennent de Claude Code, sur votre ordinateur.",
  afterCreation:
    "Les connecteurs viennent de Claude Code, sur votre ordinateur : retrouvez-les dans les outils de l'entreprise une fois celle-ci créée.",
  notLinked: "Reliez votre ordinateur pour voir les connecteurs de Claude Code",
  unavailable: "Claude Code n'est pas disponible sur votre ordinateur.",
  empty: "Aucun connecteur dans Claude Code pour le moment.",
  truncated: "Certains connecteurs ne sont pas affichés.",
  keys: "Les clés éventuelles se saisissent sur l'ordinateur.",
  approval: "L'ajout et le retrait se confirment sur votre ordinateur.",
  claudeAi: "À retirer depuis claude.ai",
  managed: "Lecture seule : géré par votre organisation",
  autoAllowLabel: "Autoriser automatiquement",
  autoAllowWarning: "Les agents agiront sans vous demander, y compris pour modifier.",
  autoAllowManaged: "Géré par votre organisation : son autorisation ne peut pas être modifiée ici.",
  awaitingConsent: "Confirmez sur votre ordinateur…",
} as const;

const SCOPE_LABELS = {
  user: "Ajouté par vous",
  claudeai: "claude.ai",
  managed: "Géré par votre organisation",
} as const;

const STATUS_VIEWS: Record<ClaudeConnectorStatus, { label: string; tone: ConnectorTone }> = {
  connected: { label: "Connecté", tone: "ok" },
  needs_auth: { label: "Connexion requise", tone: "warning" },
  failed: { label: "Échec de connexion", tone: "error" },
  pending: { label: "En attente", tone: "neutral" },
  disabled: { label: "Désactivé", tone: "neutral" },
};

export type ConnectorTone = "ok" | "warning" | "error" | "neutral";

export interface ConnectorButtonView {
  readonly label: string;
  /** Nom lu par un lecteur d'écran : le bouton nomme le connecteur. */
  readonly accessibleLabel: string;
  readonly disabled: boolean;
}

/** Interrupteur « Autoriser automatiquement » d'un connecteur (#298). */
export interface ConnectorAutoAllowView {
  readonly checked: boolean;
  /** Pendant une demande, ou pour un connecteur géré. */
  readonly disabled: boolean;
  readonly label: string;
  /** Nom lu par un lecteur d'écran : l'interrupteur nomme le connecteur. */
  readonly accessibleLabel: string;
  /** L'état en toutes lettres : jamais porté par la couleur seule. */
  readonly stateLabel: "Activé" | "Désactivé";
  /** Ce que cela implique ; lu avec l'interrupteur. */
  readonly warning: string;
  /** Pourquoi il est désactivé (connecteur géré), sinon `null`. */
  readonly reason: string | null;
}

export interface ConnectorRowView {
  readonly name: string;
  readonly initial: string;
  readonly scopeLabel: string;
  readonly statusLabel: string;
  readonly tone: ConnectorTone;
  /** Adresse nettoyée ou programme seul ; `null` pour un connecteur claude.ai. */
  readonly detail: string | null;
  readonly login: ConnectorButtonView | null;
  readonly remove: ConnectorButtonView | null;
  /** Mention à la place du bouton « Retirer » (claude.ai, géré). */
  readonly note: string | null;
  /** `null` : version négociée inférieure à 28, l'interrupteur n'est pas proposé. */
  readonly autoAllow: ConnectorAutoAllowView | null;
  /** L'accord se donne sur l'ordinateur (activation en cours, ou autre opération en attente d'accord). */
  readonly awaitingConsent: boolean;
}

/** Initiale sûre : première lettre ou chiffre du nom (un nom commençant par `<` ne donne pas `<`). */
const initialOf = (name: string): string =>
  (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toLocaleUpperCase("fr");

function detailOf(connector: ClaudeConnector): string | null {
  switch (connector.transport) {
    case "claudeai":
      return null;
    case "stdio":
      return connector.program === undefined ? null : `Commande : ${connector.program}`;
    default:
      return connector.url ?? null;
  }
}

function autoAllowView(connector: ClaudeConnector, busy: boolean): ConnectorAutoAllowView {
  const managed = connector.scope === "managed";
  const checked = !managed && connector.autoAllowed === true;
  return {
    checked,
    disabled: managed || busy,
    label: CONNECTORS_TEXT.autoAllowLabel,
    accessibleLabel: `${CONNECTORS_TEXT.autoAllowLabel} ${connector.name}`,
    stateLabel: checked ? "Activé" : "Désactivé",
    warning: CONNECTORS_TEXT.autoAllowWarning,
    reason: managed ? CONNECTORS_TEXT.autoAllowManaged : null,
  };
}

export function connectorRowView(
  connector: ClaudeConnector,
  working: boolean,
  options: {
    readonly trustSupported?: boolean;
    /** Demande d'autorisation en cours : l'état voulu ; `undefined` si aucune. */
    readonly trusting?: boolean;
  } = {},
): ConnectorRowView {
  const { trustSupported = false, trusting } = options;
  const status = STATUS_VIEWS[connector.status];
  const button = (label: string, verb: string): ConnectorButtonView => ({
    label,
    accessibleLabel: `${verb} ${connector.name}`,
    disabled: working,
  });
  const note =
    connector.scope === "claudeai"
      ? CONNECTORS_TEXT.claudeAi
      : connector.scope === "managed"
        ? CONNECTORS_TEXT.managed
        : null;
  return {
    name: connector.name,
    initial: initialOf(connector.name),
    scopeLabel: SCOPE_LABELS[connector.scope],
    statusLabel: status.label,
    tone: status.tone,
    detail: detailOf(connector),
    login: canLogInClaudeConnector(connector)
      ? {
          label: "Se connecter",
          accessibleLabel: `Se connecter à ${connector.name}`,
          disabled: working,
        }
      : null,
    remove: connector.removable ? button("Retirer", "Retirer") : null,
    note,
    autoAllow: trustSupported ? autoAllowView(connector, working || trusting !== undefined) : null,
    awaitingConsent: working || trusting === true,
  };
}

export type ClaudeConnectorsSectionView =
  | { readonly kind: "not_linked"; readonly message: string }
  | { readonly kind: "loading" }
  | { readonly kind: "unavailable"; readonly message: string }
  | {
      readonly kind: "ready";
      readonly rows: readonly ConnectorRowView[];
      readonly empty: string | null;
      readonly truncatedNote: string | null;
    };

/** Ce que la section affiche : l'état de la liste, selon que l'ordinateur est relié ou non. */
export function claudeConnectorsView(
  state: ConnectorsState,
  access: { readonly available: boolean; readonly trustSupported?: boolean },
): ClaudeConnectorsSectionView {
  if (!access.available) return { kind: "not_linked", message: CONNECTORS_TEXT.notLinked };
  const { list } = state;
  if (list === null) return { kind: "loading" };
  if (list.state === "unavailable") {
    return { kind: "unavailable", message: CONNECTORS_TEXT.unavailable };
  }
  return {
    kind: "ready",
    rows: list.connectors.map((connector) =>
      connectorRowView(connector, state.working.includes(connector.name), {
        trustSupported: access.trustSupported === true,
        trusting: state.trusting[connector.name],
      }),
    ),
    empty: list.connectors.length === 0 ? CONNECTORS_TEXT.empty : null,
    truncatedNote: list.truncated ? CONNECTORS_TEXT.truncated : null,
  };
}

export interface ConnectorNoticeView {
  readonly tone: "ok" | "error";
  readonly text: string;
}

const NOT_LINKED = "Reliez votre ordinateur pour modifier les connecteurs de Claude Code.";
const BINARY_NOT_FOUND = "Claude Code est introuvable sur votre ordinateur.";
const NO_APPROVAL =
  "Aucune fenêtre d'accord n'a pu s'afficher sur votre ordinateur : ouvrez l'application de bureau ou un terminal.";
const NO_ANSWER = "L'ordinateur n'a pas répondu : vérifiez qu'il est relié, puis réessayez.";
const TIMEOUT = "L'accord n'a pas été donné à temps : réessayez.";

/** Pourquoi une autorisation automatique n'a pas abouti, en français ; rien n'a été modifié. */
export function describeTrustFailure(
  reason: ClaudeConnectorTrustFailureReason | ConnectorLinkFailure,
  name: string,
): string {
  switch (reason) {
    case "consent_refused":
      return `Autorisation de ${name} refusée sur votre ordinateur : rien n'a été modifié.`;
    case "not_found":
      return `${name} n'est plus dans Claude Code : actualisez la liste.`;
    case "not_allowed":
      return `${name} est géré par votre organisation : son autorisation ne peut pas être modifiée ici.`;
    case "no_answer":
      return NO_ANSWER;
    case "not_linked":
      return NOT_LINKED;
    case "failed":
      return `L'autorisation de ${name} n'a pas pu être enregistrée : réessayez.`;
  }
}

/** Annonce du dernier résultat, en français ; le nom d'un connecteur est inséré tel quel (texte). */
export function connectorNoticeView(notice: ConnectorNotice): ConnectorNoticeView {
  const error = (text: string): ConnectorNoticeView => ({ tone: "error", text });
  const ok = (text: string): ConnectorNoticeView => ({ tone: "ok", text });
  switch (notice.kind) {
    case "added":
      return ok(`Connecteur ${notice.name} ajouté à Claude Code.`);
    case "removed":
      return ok(`Connecteur ${notice.name} retiré de Claude Code.`);
    case "login_started":
      return ok(
        `Terminez la connexion de ${notice.name} dans la fenêtre ouverte sur votre ordinateur.`,
      );
    case "unlinked":
      return error(NOT_LINKED);
    case "trusted":
      return ok(
        notice.trusted
          ? `Les agents utilisent désormais ${notice.name} sans demander.`
          : `Les agents demanderont de nouveau avant d'utiliser ${notice.name}.`,
      );
    case "trust_failed":
      return error(describeTrustFailure(notice.reason, notice.name));
    case "add_failed":
      switch (notice.reason) {
        case "declined":
          return error("Ajout refusé sur votre ordinateur : rien n'a été modifié.");
        case "no_local_approval":
          return error(NO_APPROVAL);
        case "already_exists":
          return error("Un connecteur de ce nom existe déjà dans Claude Code.");
        case "invalid_connector":
          return error("Ce connecteur n'est pas valide : vérifiez son nom et son adresse.");
        case "binary_not_found":
          return error(BINARY_NOT_FOUND);
        case "timeout":
          return error(TIMEOUT);
        case "no_answer":
          return error(NO_ANSWER);
        case "not_linked":
          return error(NOT_LINKED);
        case "failed":
          return error("L'ajout a échoué : réessayez.");
      }
    case "remove_failed":
      switch (notice.reason) {
        case "declined":
          return error(
            `Retrait de ${notice.name} refusé sur votre ordinateur : rien n'a été modifié.`,
          );
        case "no_local_approval":
          return error(NO_APPROVAL);
        case "not_removable":
          return error(`${notice.name} ne peut pas être retiré d'ici.`);
        case "unknown_connector":
          return error(`${notice.name} n'est plus dans Claude Code : actualisez la liste.`);
        case "binary_not_found":
          return error(BINARY_NOT_FOUND);
        case "timeout":
          return error(TIMEOUT);
        case "no_answer":
          return error(NO_ANSWER);
        case "not_linked":
          return error(NOT_LINKED);
        case "failed":
          return error(`Le retrait de ${notice.name} a échoué : réessayez.`);
      }
    case "login_failed":
      switch (notice.reason) {
        case "no_terminal":
          return error(
            `Aucun terminal n'a pu s'ouvrir sur votre ordinateur pour connecter ${notice.name}.`,
          );
        case "not_loginable":
          return error(`${notice.name} ne peut pas être connecté dans son état actuel.`);
        case "unknown_connector":
          return error(`${notice.name} n'est plus dans Claude Code : actualisez la liste.`);
        case "binary_not_found":
          return error(BINARY_NOT_FOUND);
        case "failed":
          return error(`La connexion de ${notice.name} n'a pas pu démarrer : réessayez.`);
      }
  }
}

// --- Formulaire « Ajouter un connecteur » --------------------------------------------------------

export interface ConnectorForm {
  readonly name: string;
  readonly transport: "http" | "sse" | "stdio";
  readonly url: string;
  readonly command: string;
}

export const EMPTY_CONNECTOR_FORM: ConnectorForm = {
  name: "",
  transport: "http",
  url: "",
  command: "",
};

export type ConnectorFormField = "name" | "url" | "command";

export interface ConnectorFormErrors {
  readonly name?: string;
  readonly url?: string;
  readonly command?: string;
  /** Refus qui ne tient à aucun champ. */
  readonly form?: string;
}

export type ConnectorFormResult =
  | {
      readonly ok: true;
      readonly draft: Extract<ReturnType<typeof createClaudeConnectorDraft>, { ok: true }>["value"];
    }
  | { readonly ok: false; readonly errors: ConnectorFormErrors };

/** Valide la saisie avec les règles du domaine (celles du bridge) ; le refus se rend sur son champ. */
export function validateConnectorForm(form: ConnectorForm): ConnectorFormResult {
  const input: ConnectorDraftInput =
    form.transport === "stdio"
      ? { name: form.name, transport: "stdio", command: form.command }
      : { name: form.name, transport: form.transport, url: form.url };
  const created = createClaudeConnectorDraft(input);
  if (created.ok) return { ok: true, draft: created.value };
  const field = "field" in created.error ? created.error.field : undefined;
  const known = field === "name" || field === "url" || field === "command" ? field : "form";
  return { ok: false, errors: { [known]: created.error.message } };
}

/** Formulaire prérempli (registre officiel, connecteur courant) : jamais de secret, l'adresse seule. */
export function connectorFormOf(prefill: ConnectorDraftInput): ConnectorForm {
  return {
    name: prefill.name,
    transport:
      prefill.transport === "sse" || prefill.transport === "stdio" ? prefill.transport : "http",
    url: prefill.url ?? "",
    command: prefill.command ?? "",
  };
}
