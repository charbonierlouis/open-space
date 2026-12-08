import { BROWSER_AGENT_TOOL_PREFIX, type BrowserSessionState } from "@open-space/shared/domain";
import type { Id } from "@open-space/shared/domain";
import type { BrowserAction, PermissionRequest, SessionEvent } from "./session-events";

export type { BrowserAction } from "./session-events";

/** Au plus ce nombre d'actions gardées dans le journal d'un navigateur : les plus anciennes cèdent la place. */
export const MAX_BROWSER_ACTIONS_KEPT = 100;

/** Le navigateur d'un agent, tel que la vue en direct le montre. */
export interface AgentBrowser {
  readonly agentId: Id;
  readonly taskId?: Id;
  /** Jamais `idle` : un navigateur fermé n'est pas sur le tableau. */
  readonly state: BrowserSessionState;
  readonly url?: string;
  readonly message?: string;
  /** Journal des actions, de la plus ancienne à la plus récente. */
  readonly actions: readonly BrowserAction[];
}

export type BrowserBoard = Readonly<Record<Id, AgentBrowser>>;

const withoutAgent = (board: BrowserBoard, agentId: Id): BrowserBoard => {
  return Object.fromEntries(Object.entries(board).filter(([id]) => id !== agentId));
};

const fresh = (agentId: Id, taskId: Id | undefined): AgentBrowser => ({
  agentId,
  ...(taskId !== undefined ? { taskId } : {}),
  state: "active",
  actions: [],
});

function upsertAction(
  actions: readonly BrowserAction[],
  action: BrowserAction,
): readonly BrowserAction[] {
  const index = actions.findIndex((known) => known.actionId === action.actionId);
  if (index >= 0) return actions.map((known, i) => (i === index ? action : known));
  return [...actions, action].slice(-MAX_BROWSER_ACTIONS_KEPT);
}

/**
 * Effet d'un événement sur les navigateurs des agents (fonction pure). L'état `idle` (contexte
 * détruit) retire le navigateur, journal compris ; les images ne passent pas ici (`BrowserFrames`) ; une action de même `actionId` remplace la précédente (rejeu du
 * journal idempotent) ; la perte du lien oublie tout. Même référence quand rien ne change.
 */
export function applyToBrowsers(board: BrowserBoard, event: SessionEvent): BrowserBoard {
  switch (event.type) {
    case "browser_state": {
      if (event.state === "idle")
        return board[event.agentId] ? withoutAgent(board, event.agentId) : board;
      const known = board[event.agentId] ?? fresh(event.agentId, event.taskId);
      return {
        ...board,
        [event.agentId]: {
          agentId: known.agentId,
          actions: known.actions,
          ...(known.taskId !== undefined ? { taskId: known.taskId } : {}),
          ...(known.url !== undefined ? { url: known.url } : {}),
          ...(event.taskId !== undefined ? { taskId: event.taskId } : {}),
          state: event.state,
          ...(event.url !== undefined ? { url: event.url } : {}),
          ...(event.message !== undefined ? { message: event.message } : {}),
        },
      };
    }
    case "browser_action": {
      // Une action tardive, après la fin de la session (`idle`), ne rouvre pas le navigateur.
      const known = board[event.agentId];
      if (!known) return board;
      const { action } = event;
      return {
        ...board,
        [event.agentId]: {
          ...known,
          ...(action.kind === "navigate" && action.outcome === "done" ? { url: action.url } : {}),
          actions: upsertAction(known.actions, action),
        },
      };
    }
    case "tool":
      return event.tool.startsWith(BROWSER_AGENT_TOOL_PREFIX) && !board[event.agentId]
        ? { ...board, [event.agentId]: fresh(event.agentId, event.taskId) }
        : board;
    case "unlinked":
      return Object.keys(board).length === 0 ? board : {};
    default:
      return board;
  }
}

/** L'action la plus récente qui attend l'accord de l'utilisateur. */
export function pendingAction(browser: AgentBrowser): BrowserAction | undefined {
  return browser.actions.findLast((action) => action.outcome === "awaiting_permission");
}

/** Agents dont le navigateur est ouvert (en route, piloté ou repris) : ceux qui « partagent leur écran ». */
export function browserDrivingAgentIds(board: BrowserBoard): ReadonlySet<Id> {
  return new Set(
    Object.values(board)
      .filter((browser) => browser.state !== "stopped")
      .map((browser) => browser.agentId),
  );
}

/** « Prendre la main » : seulement quand l'agent pilote. */
export const canTakeOver = (browser: AgentBrowser): boolean => browser.state === "active";

/** « Arrêter » : tant que le navigateur n'est pas déjà arrêté. */
export const canStop = (browser: AgentBrowser): boolean => browser.state !== "stopped";

/** L'action en attente d'accord et la demande de permission qui lui correspond. */
export function pendingApproval(
  browser: AgentBrowser,
  permissions: readonly PermissionRequest[],
): { action: BrowserAction; request: PermissionRequest } | undefined {
  const action = pendingAction(browser);
  if (action?.requestId === undefined) return undefined;
  const request = permissions.find((known) => known.requestId === action.requestId);
  return request ? { action, request } : undefined;
}

/**
 * Le flux d'images n'est demandé que si la vue est à l'écran (onglet « En direct » ouvert, panneau
 * non masqué), la page visible et le navigateur en marche (piloté ou repris, ni au démarrage ni arrêté).
 */
export function browserWatchWanted(input: {
  tabShown: boolean;
  panelHidden: boolean;
  browserState: BrowserSessionState | "idle";
  pageVisible: boolean;
}): boolean {
  const running = input.browserState === "active" || input.browserState === "taken_over";
  return input.tabShown && !input.panelHidden && input.pageVisible && running;
}
