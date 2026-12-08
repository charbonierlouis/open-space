import { BROWSER_AGENT_TOOL_PREFIX, type BrowserSessionState } from "@open-space/shared/domain";
import type { Id } from "@open-space/shared/domain";
import type { BrowserAction, BrowserFrame, SessionEvent } from "./session-events";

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
  /** Dernière image reçue (seulement tant que la vue est regardée). */
  readonly frame: BrowserFrame | null;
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
  frame: null,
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
 * détruit) retire le navigateur, image et journal compris ; une image plus ancienne que la
 * dernière affichée est ignorée ; une action de même `actionId` remplace la précédente (rejeu du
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
          frame: known.frame,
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
    case "browser_frame": {
      const known = board[event.agentId] ?? fresh(event.agentId, event.taskId);
      if (known.frame && event.frame.seq <= known.frame.seq) return board;
      return {
        ...board,
        [event.agentId]: { ...known, url: event.frame.url, frame: event.frame },
      };
    }
    case "browser_action": {
      const known = board[event.agentId] ?? fresh(event.agentId, event.taskId);
      return {
        ...board,
        [event.agentId]: { ...known, actions: upsertAction(known.actions, event.action) },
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
