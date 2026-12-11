import type { DiscoveryReport } from "../domain/tool-import";
import type { ImportOutcome } from "./import-installed-tools";
import {
  EMPTY_IMPORT_SELECTION,
  toggleEntry,
  toggleKeepSecrets,
  type ImportSelection,
} from "./tool-import-list";
import type { SecretsReply } from "./tool-import-result";

/**
 * Où en est la boîte « Importer depuis mon Claude » (#148) :
 *  - `idle` : fermée ; `loading` : demande envoyée, liste attendue ; `unavailable` : rien n'est parti,
 *    le lien est perdu ou le bridge n'a pas répondu ;
 *  - `ready` : liste affichée avec la sélection ; `importing` : ajouts en cours (cases figées) ;
 *  - `done` : issue de l'import et, si demandé, réponse du coffre local.
 */
export type ImportFlowState =
  | { readonly phase: "idle" }
  | { readonly phase: "loading" }
  | { readonly phase: "unavailable" }
  | {
      readonly phase: "ready";
      readonly report: DiscoveryReport;
      readonly selection: ImportSelection;
    }
  | {
      readonly phase: "importing";
      readonly report: DiscoveryReport;
      readonly selection: ImportSelection;
    }
  | {
      readonly phase: "done";
      readonly outcome: ImportOutcome;
      readonly reply: SecretsReply | null;
      /** La réponse du coffre n'est jamais venue (`lost`) ou a été refusée (`refused`). */
      readonly secretsIssue?: SecretsIssue;
    };

/** Pourquoi le rangement des secrets n'a pas abouti sans réponse du coffre. */
export type SecretsIssue = "lost" | "refused";

export type ImportFlowEvent =
  | { readonly type: "discovered"; readonly report: DiscoveryReport }
  | { readonly type: "toggle"; readonly entryId: string }
  | { readonly type: "keep_secrets"; readonly entryId: string }
  | { readonly type: "importing" }
  | { readonly type: "imported"; readonly outcome: ImportOutcome }
  | { readonly type: "secrets_stored"; readonly reply: SecretsReply }
  | { readonly type: "secrets_timeout" }
  | { readonly type: "secrets_error"; readonly requestId: string }
  | { readonly type: "unavailable" }
  | { readonly type: "unlinked" };

export const INITIAL_IMPORT_FLOW: ImportFlowState = { phase: "idle" };

export const startImportFlow = (): ImportFlowState => ({ phase: "loading" });

/** Le rangement a été demandé et n'a encore ni réponse ni échec connu. */
export const awaitsSecrets = (state: ImportFlowState): boolean =>
  state.phase === "done" &&
  state.reply === null &&
  state.secretsIssue === undefined &&
  state.outcome.secrets.requestId !== null &&
  state.outcome.secrets.sent;

export function applyImportFlow(state: ImportFlowState, event: ImportFlowEvent): ImportFlowState {
  switch (event.type) {
    case "discovered":
      // Une liste n'est attendue qu'après une demande ; une nouvelle liste repart d'une sélection vide.
      return state.phase === "loading" || state.phase === "ready"
        ? { phase: "ready", report: event.report, selection: EMPTY_IMPORT_SELECTION }
        : state;
    case "toggle":
      return state.phase === "ready"
        ? { ...state, selection: toggleEntry(state.selection, event.entryId) }
        : state;
    case "keep_secrets":
      return state.phase === "ready"
        ? { ...state, selection: toggleKeepSecrets(state.selection, event.entryId) }
        : state;
    case "importing":
      return state.phase === "ready" ? { ...state, phase: "importing" } : state;
    case "imported":
      return state.phase === "importing"
        ? { phase: "done", outcome: event.outcome, reply: null }
        : state;
    case "secrets_stored":
      return state.phase === "done" && state.outcome.secrets.requestId === event.reply.requestId
        ? { ...state, reply: event.reply }
        : state;
    case "secrets_timeout":
      return awaitsSecrets(state) && state.phase === "done"
        ? { ...state, secretsIssue: "lost" }
        : state;
    case "secrets_error":
      return awaitsSecrets(state) &&
        state.phase === "done" &&
        state.outcome.secrets.requestId === event.requestId
        ? { ...state, secretsIssue: "refused" }
        : state;
    case "unavailable":
      return state.phase === "loading" || state.phase === "ready"
        ? { phase: "unavailable" }
        : state;
    case "unlinked":
      // L'import en cours reste ; la liste et ses `entryId` ne sont plus fiables ; une réponse du coffre
      // attendue est perdue avec le lien.
      if (state.phase === "loading" || state.phase === "ready") return { phase: "unavailable" };
      return state.phase === "done" && awaitsSecrets(state)
        ? { ...state, secretsIssue: "lost" }
        : state;
  }
}
