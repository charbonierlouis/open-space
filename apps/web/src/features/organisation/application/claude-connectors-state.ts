import type {
  ClaudeConnectorAddFailureReason,
  ClaudeConnectorLoginFailureReason,
  ClaudeConnectorRemoveFailureReason,
  ClaudeConnectorTrustFailureReason,
} from "@open-space/shared/domain";
import type {
  ClaudeConnectorsList,
  ConnectorAddOutcome,
  ConnectorLinkFailure,
  ConnectorRemoveOutcome,
  ConnectorTrustOutcome,
} from "./claude-connectors-bridge";

/** Dernier résultat à annoncer à l'utilisateur ; le texte français est l'affaire de la présentation. */
export type ConnectorNotice =
  | { readonly kind: "added"; readonly name: string }
  | { readonly kind: "removed"; readonly name: string }
  | { readonly kind: "login_started"; readonly name: string }
  | {
      readonly kind: "add_failed";
      readonly reason: ClaudeConnectorAddFailureReason | ConnectorLinkFailure;
    }
  | {
      readonly kind: "remove_failed";
      readonly name: string;
      readonly reason: ClaudeConnectorRemoveFailureReason | ConnectorLinkFailure;
    }
  | {
      readonly kind: "login_failed";
      readonly name: string;
      readonly reason: ClaudeConnectorLoginFailureReason;
    }
  /** Autorisation automatique accordée (`trusted: true`) ou retirée (`false`). */
  | { readonly kind: "trusted"; readonly name: string; readonly trusted: boolean }
  | {
      readonly kind: "trust_failed";
      readonly name: string;
      readonly trusted: boolean;
      readonly reason: ClaudeConnectorTrustFailureReason | ConnectorLinkFailure;
    }
  /** L'ordinateur n'est plus relié : rien n'est parti, ou le lien s'est perdu. */
  | { readonly kind: "unlinked" };

/** Ce que l'écran des connecteurs sait de Claude Code : la liste, les opérations en cours, la dernière annonce. */
export interface ConnectorsState {
  /** `null` : pas encore reçue (ou lien perdu). */
  readonly list: ClaudeConnectorsList | null;
  readonly refreshing: boolean;
  /** Noms des connecteurs dont une connexion ou un retrait est en cours. */
  readonly working: readonly string[];
  readonly adding: boolean;
  /** Demandes d'autorisation automatique en cours : nom → état voulu (`true` : accord sur l'ordinateur attendu). */
  readonly trusting: Readonly<Record<string, boolean>>;
  readonly notice: ConnectorNotice | null;
}

export type ConnectorsEvent =
  | { readonly type: "list_requested" }
  | { readonly type: "listed"; readonly list: ClaudeConnectorsList }
  | { readonly type: "unlinked" }
  | { readonly type: "add_started" }
  | { readonly type: "add_done"; readonly outcome: ConnectorAddOutcome }
  | { readonly type: "remove_started"; readonly name: string }
  | {
      readonly type: "remove_done";
      readonly name: string;
      readonly outcome: ConnectorRemoveOutcome;
    }
  | { readonly type: "login_requested"; readonly name: string }
  | { readonly type: "login_started"; readonly name: string }
  | {
      readonly type: "login_failed";
      readonly name: string;
      readonly reason: ClaudeConnectorLoginFailureReason;
    }
  /** La demande de connexion n'est pas partie (ordinateur non relié). */
  | { readonly type: "login_not_sent"; readonly name: string }
  | { readonly type: "trust_started"; readonly name: string; readonly trusted: boolean }
  | {
      readonly type: "trust_done";
      readonly name: string;
      readonly trusted: boolean;
      readonly outcome: ConnectorTrustOutcome;
    }
  | { readonly type: "notice_dismissed" };

export const INITIAL_CONNECTORS_STATE: ConnectorsState = {
  list: null,
  refreshing: false,
  working: [],
  adding: false,
  trusting: {},
  notice: null,
};

const start = (working: readonly string[], name: string): readonly string[] =>
  working.includes(name) ? working : [...working, name];
const stop = (working: readonly string[], name: string): readonly string[] =>
  working.filter((candidate) => candidate !== name);

/** Transition pure de l'état des connecteurs : aucune entrée-sortie, l'état reçu n'est jamais modifié. */
export function applyConnectorsEvent(
  state: ConnectorsState,
  event: ConnectorsEvent,
): ConnectorsState {
  switch (event.type) {
    case "list_requested":
      return { ...state, refreshing: true };
    case "listed":
      return { ...state, list: event.list, refreshing: false };
    case "unlinked":
      return { ...INITIAL_CONNECTORS_STATE, notice: { kind: "unlinked" } };
    case "add_started":
      return { ...state, adding: true };
    case "add_done":
      return {
        ...state,
        adding: false,
        notice: event.outcome.ok
          ? { kind: "added", name: event.outcome.name }
          : { kind: "add_failed", reason: event.outcome.reason },
      };
    case "remove_started":
      return { ...state, working: start(state.working, event.name) };
    case "remove_done":
      return {
        ...state,
        working: stop(state.working, event.name),
        notice: event.outcome.ok
          ? { kind: "removed", name: event.name }
          : { kind: "remove_failed", name: event.name, reason: event.outcome.reason },
      };
    case "login_requested":
      return { ...state, working: start(state.working, event.name) };
    case "login_started":
      return {
        ...state,
        working: stop(state.working, event.name),
        notice: { kind: "login_started", name: event.name },
      };
    case "login_failed":
      return {
        ...state,
        working: stop(state.working, event.name),
        notice: { kind: "login_failed", name: event.name, reason: event.reason },
      };
    case "login_not_sent":
      return { ...state, working: stop(state.working, event.name), notice: { kind: "unlinked" } };
    case "trust_started":
      return { ...state, trusting: { ...state.trusting, [event.name]: event.trusted } };
    case "trust_done": {
      const trusting = Object.fromEntries(
        Object.entries(state.trusting).filter(([name]) => name !== event.name),
      );
      return {
        ...state,
        trusting,
        notice: event.outcome.ok
          ? { kind: "trusted", name: event.name, trusted: event.outcome.trusted }
          : {
              kind: "trust_failed",
              name: event.name,
              trusted: event.trusted,
              reason: event.outcome.reason,
            },
      };
    }
    case "notice_dismissed":
      return { ...state, notice: null };
  }
}
