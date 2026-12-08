import { describe, expect, it } from "vitest";
import {
  MAX_BROWSER_ACTIONS_KEPT,
  applyToBrowsers,
  browserDrivingAgentIds,
  browserWatchWanted,
  canStop,
  canTakeOver,
  pendingAction,
  pendingApproval,
  type BrowserAction,
  type BrowserBoard,
} from "./browser-session";
import type { BrowserFrame, PermissionRequest, SessionEvent } from "./session-events";

const frame = (seq: number, extra: Partial<BrowserFrame> = {}): BrowserFrame => ({
  seq,
  data: "AAAA",
  width: 1280,
  height: 800,
  url: "https://boutique-demo.fr/",
  at: seq,
  ...extra,
});
const frameEvent = (seq: number, agentId = "a1"): SessionEvent => ({
  type: "browser_frame",
  agentId,
  taskId: "t1",
  frame: frame(seq),
});
const action = (actionId: string, extra: Partial<BrowserAction> = {}): BrowserAction => ({
  actionId,
  kind: "click",
  url: "https://boutique-demo.fr/",
  outcome: "done",
  at: 1,
  ...extra,
});
const actionEvent = (a: BrowserAction, agentId = "a1"): SessionEvent => ({
  type: "browser_action",
  agentId,
  taskId: "t1",
  action: a,
});
const state = (
  value: "idle" | "starting" | "active" | "taken_over" | "stopped",
  extra: { url?: string; message?: string } = {},
): SessionEvent => ({ type: "browser_state", agentId: "a1", taskId: "t1", state: value, ...extra });

describe("applyToBrowsers", () => {
  it("enregistre l'état du navigateur d'un agent et son URL", () => {
    const board = applyToBrowsers({}, state("active", { url: "https://boutique-demo.fr/mug" }));
    expect(board.a1).toMatchObject({
      state: "active",
      url: "https://boutique-demo.fr/mug",
      actions: [],
    });
  });

  it("retire l'agent à l'état idle (contexte détruit : journal oublié)", () => {
    let board = applyToBrowsers({}, state("active"));
    board = applyToBrowsers(board, actionEvent(action("x")));
    expect(applyToBrowsers(board, state("idle"))).toEqual({});
  });

  it("ne change rien (même référence) pour idle sans navigateur connu", () => {
    const board: BrowserBoard = {};
    expect(applyToBrowsers(board, state("idle"))).toBe(board);
  });

  it("garde le journal à l'état stopped", () => {
    let board = applyToBrowsers({}, state("active"));
    board = applyToBrowsers(board, actionEvent(action("x")));
    board = applyToBrowsers(board, state("stopped"));
    expect(board.a1!.state).toBe("stopped");
    expect(board.a1!.actions).toHaveLength(1);
  });

  it("ignore les images (elles ne passent pas par le tableau : un store dédié les porte)", () => {
    const board = applyToBrowsers({}, state("active"));
    expect(applyToBrowsers(board, frameEvent(1))).toBe(board);
  });

  it("ignore une image ou une action tardive d'un agent sans navigateur (après idle)", () => {
    const board: BrowserBoard = {};
    expect(applyToBrowsers(board, frameEvent(1))).toBe(board);
    expect(applyToBrowsers(board, actionEvent(action("x1")))).toBe(board);
  });

  it("suit l'URL d'une navigation réussie", () => {
    let board = applyToBrowsers({}, state("active", { url: "https://a.fr/" }));
    board = applyToBrowsers(
      board,
      actionEvent(action("x1", { kind: "navigate", url: "https://b.fr/page" })),
    );
    expect(board.a1!.url).toBe("https://b.fr/page");
    board = applyToBrowsers(
      board,
      actionEvent(action("x2", { kind: "navigate", url: "https://c.fr/", outcome: "failed" })),
    );
    expect(board.a1!.url).toBe("https://b.fr/page");
  });

  it("ajoute une action au journal, de la plus ancienne à la plus récente", () => {
    let board = applyToBrowsers({}, state("active"));
    board = applyToBrowsers(board, actionEvent(action("x1")));
    board = applyToBrowsers(board, actionEvent(action("x2")));
    expect(board.a1!.actions.map((a) => a.actionId)).toEqual(["x1", "x2"]);
  });

  it("remplace sur place l'entrée de même actionId (idempotent, rejeu du journal)", () => {
    let board = applyToBrowsers({}, state("active"));
    board = applyToBrowsers(board, actionEvent(action("x1", { outcome: "awaiting_permission" })));
    board = applyToBrowsers(board, actionEvent(action("x2")));
    board = applyToBrowsers(board, actionEvent(action("x1", { outcome: "done" })));
    expect(board.a1!.actions.map((a) => [a.actionId, a.outcome])).toEqual([
      ["x1", "done"],
      ["x2", "done"],
    ]);
  });

  it("borne le journal : les plus anciennes entrées cèdent la place", () => {
    let board: BrowserBoard = applyToBrowsers({}, state("active"));
    for (let i = 0; i < MAX_BROWSER_ACTIONS_KEPT + 5; i += 1) {
      board = applyToBrowsers(board, actionEvent(action(`x${i}`)));
    }
    const ids = board.a1!.actions.map((a) => a.actionId);
    expect(ids).toHaveLength(MAX_BROWSER_ACTIONS_KEPT);
    expect(ids[0]).toBe("x5");
    expect(ids.at(-1)).toBe(`x${MAX_BROWSER_ACTIONS_KEPT + 4}`);
  });

  it("une outil du navigateur vu avant tout état signale un navigateur actif", () => {
    const board = applyToBrowsers(
      {},
      {
        type: "tool",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u1",
        tool: "mcp__open_space_browser__navigate",
      },
    );
    expect(board.a1!.state).toBe("active");
  });

  it("ignore les autres outils et événements", () => {
    const board: BrowserBoard = {};
    expect(
      applyToBrowsers(board, {
        type: "tool",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u",
        tool: "Read",
      }),
    ).toBe(board);
    expect(
      applyToBrowsers(board, { type: "message", agentId: "a1", taskId: "t1", text: "x" }),
    ).toBe(board);
  });

  it("oublie tout quand l'ordinateur n'est plus relié", () => {
    const board = applyToBrowsers({}, state("active"));
    expect(applyToBrowsers(board, { type: "unlinked" })).toEqual({});
  });
});

describe("pendingAction", () => {
  it("renvoie l'action la plus récente en attente d'accord", () => {
    let board = applyToBrowsers({}, state("active"));
    board = applyToBrowsers(board, actionEvent(action("x1", { outcome: "awaiting_permission" })));
    board = applyToBrowsers(board, actionEvent(action("x2")));
    expect(pendingAction(board.a1!)?.actionId).toBe("x1");
  });

  it("renvoie undefined quand aucune action n'attend", () => {
    const board = applyToBrowsers(applyToBrowsers({}, state("active")), actionEvent(action("x1")));
    expect(pendingAction(board.a1!)).toBeUndefined();
  });
});

describe("browserDrivingAgentIds", () => {
  it("liste les agents dont le navigateur est ouvert (hors arrêté)", () => {
    const ev = (
      agentId: string,
      value: "starting" | "active" | "taken_over" | "stopped",
    ): SessionEvent => ({
      type: "browser_state",
      agentId,
      state: value,
    });
    let board: BrowserBoard = {};
    for (const [id, st] of [
      ["a1", "active"],
      ["a2", "stopped"],
      ["a3", "taken_over"],
      ["a4", "starting"],
    ] as const) {
      board = applyToBrowsers(board, ev(id, st));
    }
    expect(browserDrivingAgentIds(board)).toEqual(new Set(["a1", "a3", "a4"]));
    expect(browserDrivingAgentIds({})).toEqual(new Set());
  });
});

const browserIn = (st: "starting" | "active" | "taken_over" | "stopped") =>
  applyToBrowsers({}, state(st)).a1!;
const request = (requestId: string): PermissionRequest => ({
  requestId,
  agentId: "a1",
  taskId: "t1",
  toolUseId: "u1",
  tool: "mcp__open_space_browser__click",
  title: "Cliquer",
  input: {},
  truncated: false,
  expiresAt: 10,
});

describe("canTakeOver / canStop", () => {
  it("prendre la main : seulement quand l'agent pilote", () => {
    expect(canTakeOver(browserIn("active"))).toBe(true);
    for (const st of ["starting", "taken_over", "stopped"] as const)
      expect(canTakeOver(browserIn(st))).toBe(false);
  });

  it("arrêter : tant que le navigateur n'est pas déjà arrêté", () => {
    for (const st of ["starting", "active", "taken_over"] as const)
      expect(canStop(browserIn(st))).toBe(true);
    expect(canStop(browserIn("stopped"))).toBe(false);
  });
});

describe("pendingApproval", () => {
  const waiting = (requestId?: string) =>
    applyToBrowsers(
      applyToBrowsers({}, state("active")),
      actionEvent(
        action("x1", { outcome: "awaiting_permission", ...(requestId ? { requestId } : {}) }),
      ),
    ).a1!;

  it("apparie l'action en attente et sa demande de permission", () => {
    const found = pendingApproval(waiting("r1"), [request("r0"), request("r1")]);
    expect(found?.action.actionId).toBe("x1");
    expect(found?.request.requestId).toBe("r1");
  });

  it("rien sans demande correspondante, sans requestId ou sans action en attente", () => {
    expect(pendingApproval(waiting("r1"), [request("autre")])).toBeUndefined();
    expect(pendingApproval(waiting(), [request("r1")])).toBeUndefined();
    expect(pendingApproval(browserIn("active"), [request("r1")])).toBeUndefined();
  });
});

describe("browserWatchWanted", () => {
  const base = {
    tabShown: true,
    panelHidden: false,
    browserState: "active",
    pageVisible: true,
  } as const;

  it("le flux n'est demandé que vue affichée, page visible et navigateur en marche", () => {
    expect(browserWatchWanted(base)).toBe(true);
    expect(browserWatchWanted({ ...base, browserState: "taken_over" })).toBe(true);
  });

  it("jamais onglet autre que « En direct », panneau caché ou page cachée", () => {
    expect(browserWatchWanted({ ...base, tabShown: false })).toBe(false);
    expect(browserWatchWanted({ ...base, panelHidden: true })).toBe(false);
    expect(browserWatchWanted({ ...base, pageVisible: false })).toBe(false);
  });

  it("jamais au démarrage, arrêté ou sans navigateur", () => {
    for (const browserState of ["starting", "stopped", "idle"] as const)
      expect(browserWatchWanted({ ...base, browserState })).toBe(false);
  });
});
