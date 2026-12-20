import type { DiscoveryReport } from "../domain/tool-import";
import type { ImportOutcome } from "./import-installed-tools";
import { EMPTY_IMPORT_SELECTION, toggleEntry, type ImportSelection } from "./tool-import-list";

/**
 * Où en est la boîte « Importer mes plugins depuis Claude » (#148, #290) :
 *  - `idle` : fermée ; `loading` : demande envoyée, liste attendue ; `unavailable` : rien n'est parti,
 *    le lien est perdu ou le bridge n'a pas répondu ;
 *  - `ready` : liste affichée avec la sélection ; `importing` : ajouts en cours (cases figées) ;
 *  - `done` : issue de l'import.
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
  | { readonly phase: "done"; readonly outcome: ImportOutcome };

export type ImportFlowEvent =
  | { readonly type: "discovered"; readonly report: DiscoveryReport }
  | { readonly type: "toggle"; readonly entryId: string }
  | { readonly type: "importing" }
  | { readonly type: "imported"; readonly outcome: ImportOutcome }
  | { readonly type: "unavailable" }
  | { readonly type: "unlinked" };

export const INITIAL_IMPORT_FLOW: ImportFlowState = { phase: "idle" };

export const startImportFlow = (): ImportFlowState => ({ phase: "loading" });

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
    case "importing":
      return state.phase === "ready" ? { ...state, phase: "importing" } : state;
    case "imported":
      return state.phase === "importing" ? { phase: "done", outcome: event.outcome } : state;
    case "unavailable":
    case "unlinked":
      // La liste et ses `entryId` ne sont plus fiables ; un import en cours ou terminé reste.
      return state.phase === "loading" || state.phase === "ready"
        ? { phase: "unavailable" }
        : state;
  }
}
