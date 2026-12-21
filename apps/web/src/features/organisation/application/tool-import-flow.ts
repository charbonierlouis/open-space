import type { DiscoveryReport } from "../domain/tool-import";
import type { DesktopDiscovery, DesktopListing } from "./claude-connectors-bridge";
import type { ImportOutcome } from "./import-installed-tools";
import type { DesktopImportRow } from "./import-desktop-connectors";
import { EMPTY_IMPORT_SELECTION, toggleEntry, type ImportSelection } from "./tool-import-list";

/**
 * Ce que le flux sait de Claude Desktop (#359). Tous les champs sont absents quand l'ordinateur ne le
 * propose pas (bridge sous v29) : le flux est alors celui des plugins seuls.
 */
interface DesktopPart {
  readonly desktop?: DesktopListing;
  /** Cases cochées des connecteurs de Claude Desktop (leurs `entryId` sont ceux du bridge). */
  readonly desktopSelection?: ImportSelection;
  /** Noms des connecteurs de Claude Code, pour marquer « Déjà dans Claude Code ». */
  readonly connectorNames?: readonly string[];
}

/**
 * Où en est la boîte « Importer depuis Claude » (#148, #290, #359) :
 *  - `idle` : fermée ; `loading` : demande envoyée, liste attendue ; `unavailable` : rien n'est parti,
 *    le lien est perdu ou le bridge n'a pas répondu ;
 *  - `ready` : liste affichée avec la sélection ; `importing` : ajouts en cours (cases figées ;
 *    `waiting` : connecteur dont l'accord est attendu sur l'ordinateur) ;
 *  - `done` : issue de l'import (plugins, puis connecteurs de Claude Desktop).
 */
export type ImportFlowState =
  | { readonly phase: "idle" }
  | ({ readonly phase: "loading" } & DesktopPart)
  | { readonly phase: "unavailable" }
  | ({
      readonly phase: "ready";
      readonly report: DiscoveryReport;
      readonly selection: ImportSelection;
    } & DesktopPart)
  | ({
      readonly phase: "importing";
      readonly report: DiscoveryReport;
      readonly selection: ImportSelection;
      readonly waiting?: string;
    } & DesktopPart)
  | {
      readonly phase: "done";
      readonly outcome: ImportOutcome;
      readonly desktop?: readonly DesktopImportRow[];
    };

export type ImportFlowEvent =
  | { readonly type: "discovered"; readonly report: DiscoveryReport }
  | { readonly type: "desktop_discovered"; readonly discovery: DesktopDiscovery }
  /** Claude Desktop n'a pas répondu à temps. */
  | { readonly type: "desktop_timeout" }
  /** Noms des connecteurs de Claude Code (`connectors.listed`). */
  | { readonly type: "connectors_listed"; readonly names: readonly string[] }
  | { readonly type: "toggle"; readonly entryId: string }
  | { readonly type: "desktop_toggle"; readonly entryId: string }
  | { readonly type: "importing" }
  /** Connecteur dont l'accord est attendu sur l'ordinateur ; `null` : plus d'attente. */
  | { readonly type: "desktop_waiting"; readonly name: string | null }
  | {
      readonly type: "imported";
      readonly outcome: ImportOutcome;
      readonly desktop?: readonly DesktopImportRow[];
    }
  | { readonly type: "unavailable" }
  | { readonly type: "unlinked" };

export const INITIAL_IMPORT_FLOW: ImportFlowState = { phase: "idle" };

/** `desktop` : l'ordinateur propose aussi Claude Desktop (bridge en v29 ou plus), sa réponse est attendue. */
export const startImportFlow = (options: { readonly desktop?: boolean } = {}): ImportFlowState =>
  options.desktop ? { phase: "loading", desktop: { state: "pending" } } : { phase: "loading" };

const desktopOf = (state: ImportFlowState): DesktopPart =>
  state.phase === "loading" || state.phase === "ready" || state.phase === "importing"
    ? {
        ...(state.desktop && { desktop: state.desktop }),
        ...(state.desktopSelection && { desktopSelection: state.desktopSelection }),
        ...(state.connectorNames && { connectorNames: state.connectorNames }),
      }
    : {};

export function applyImportFlow(state: ImportFlowState, event: ImportFlowEvent): ImportFlowState {
  switch (event.type) {
    case "discovered":
      // Une liste n'est attendue qu'après une demande ; une nouvelle liste repart d'une sélection vide.
      return state.phase === "loading" || state.phase === "ready"
        ? {
            phase: "ready",
            report: event.report,
            selection: EMPTY_IMPORT_SELECTION,
            ...desktopOf(state),
          }
        : state;
    case "desktop_discovered": {
      // Seulement si Claude Desktop est interrogé ; une nouvelle découverte repart d'une sélection vide.
      if ((state.phase !== "loading" && state.phase !== "ready") || !state.desktop) return state;
      return { ...state, desktop: event.discovery, desktopSelection: EMPTY_IMPORT_SELECTION };
    }
    case "desktop_timeout":
      return (state.phase === "loading" || state.phase === "ready") &&
        state.desktop?.state === "pending"
        ? { ...state, desktop: { state: "no_answer" } }
        : state;
    case "connectors_listed":
      return state.phase === "loading" || state.phase === "ready" || state.phase === "importing"
        ? { ...state, connectorNames: event.names }
        : state;
    case "toggle":
      return state.phase === "ready"
        ? { ...state, selection: toggleEntry(state.selection, event.entryId) }
        : state;
    case "desktop_toggle":
      return state.phase === "ready" && state.desktop
        ? {
            ...state,
            desktopSelection: toggleEntry(
              state.desktopSelection ?? EMPTY_IMPORT_SELECTION,
              event.entryId,
            ),
          }
        : state;
    case "importing":
      return state.phase === "ready" ? { ...state, phase: "importing" } : state;
    case "desktop_waiting": {
      if (state.phase !== "importing") return state;
      const next = { ...state };
      delete next.waiting;
      return event.name === null ? next : { ...next, waiting: event.name };
    }
    case "imported":
      return state.phase === "importing"
        ? {
            phase: "done",
            outcome: event.outcome,
            ...(event.desktop && { desktop: event.desktop }),
          }
        : state;
    case "unavailable":
    case "unlinked":
      // La liste et ses `entryId` ne sont plus fiables ; un import en cours ou terminé reste.
      return state.phase === "loading" || state.phase === "ready"
        ? { phase: "unavailable" }
        : state;
  }
}
