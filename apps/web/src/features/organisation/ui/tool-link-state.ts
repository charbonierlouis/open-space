import type { Id } from "@open-space/shared/domain";
import type { ToolLinkNotice } from "../application/tool-link-bridge";
import type { ToolRef } from "../domain/tool";
import type { ToolLinkReport } from "../domain/tool-link";

/** Tâches dont on garde les outils indisponibles (les plus récentes) : la mémoire reste bornée. */
export const MAX_REMEMBERED_TASKS = 200;

/** Ce que le navigateur sait de la liaison des outils. */
export interface ToolLinkState {
  /** Dernier état connu de chaque outil, par identifiant. */
  readonly reports: Readonly<Record<string, ToolLinkReport>>;
  /** Outils qu'une tâche n'a pas pu utiliser, par tâche (conservés quand la liaison est perdue). */
  readonly unavailable: Readonly<Record<Id, readonly ToolLinkReport[]>>;
}

export const EMPTY_TOOL_LINK_STATE: ToolLinkState = { reports: {}, unavailable: {} };

const withReports = (
  current: Readonly<Record<string, ToolLinkReport>>,
  reports: readonly ToolLinkReport[],
): Record<string, ToolLinkReport> => {
  const next = { ...current };
  for (const report of reports) next[report.toolId] = report;
  return next;
};

export function applyToolLinkNotice(state: ToolLinkState, notice: ToolLinkNotice): ToolLinkState {
  switch (notice.type) {
    case "status":
      return { ...state, reports: withReports(state.reports, [notice.report]) };
    case "checked":
      return { ...state, reports: withReports(state.reports, notice.reports) };
    case "unavailable": {
      // Réinsérer la tâche la place en dernier : on oublie les plus anciennes au-delà de la borne.
      const { [notice.taskId]: _previous, ...others } = state.unavailable;
      void _previous;
      const entries = Object.entries({ ...others, [notice.taskId]: notice.reports });
      return {
        reports: withReports(state.reports, notice.reports),
        unavailable: Object.fromEntries(entries.slice(-MAX_REMEMBERED_TASKS)),
      };
    }
    case "unlinked":
      return { ...state, reports: {} };
  }
}

/** Outils dont l'état se demande au bridge : connecteurs et plugins (le navigateur n'est pas encore pris en charge). */
export const toolsToCheck = (tools: readonly ToolRef[]): ToolRef[] =>
  tools.filter((tool) => tool.kind !== "browser");
