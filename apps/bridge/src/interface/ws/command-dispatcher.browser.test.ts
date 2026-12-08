import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it, vi } from "vitest";
import type { BrowserEvent } from "../../domain/browser/events";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertBrowserDeps,
  inertClaudeSignInDeps,
  inertDeliverableDeps,
  inertModelDeps,
  inertUpdateDeps,
} from "./testing/browser-deps";

function setup(
  over: {
    watch?: (
      watcher: string,
      agent: string,
      send: (e: BrowserEvent) => void,
    ) => "ok" | "limit_reached";
    stop?: (agentId: string) => Promise<boolean>;
  } = {},
) {
  const calls: string[] = [];
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
    ...inertUpdateDeps,
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
    ...inertBrowserDeps,
    ...inertClaudeSignInDeps,
    ...inertDeliverableDeps,
    ...inertModelDeps,
    watchBrowser: {
      execute: (watcher, agent, send) => {
        calls.push(`watch ${watcher} ${agent}`);
        return over.watch ? over.watch(watcher, agent, send) : "ok";
      },
    },
    unwatchBrowser: { execute: (watcher, agent) => void calls.push(`unwatch ${watcher} ${agent}`) },
    stopBrowser: {
      execute: (agent) => {
        calls.push(`stop ${agent}`);
        return over.stop ? over.stop(agent) : Promise.resolve(true);
      },
    },
  });
  const dispatch = (action: "watch" | "unwatch" | "stop" | "takeover" | "resume") =>
    dispatcher.dispatch(
      { ok: true, command: { kind: "browser", action, agentId: "a1" } },
      (e) => replies.push(e),
      { origin: "https://app.example", connectionId: "c7" },
    );
  return { dispatch, calls, replies };
}

describe("CommandDispatcher — navigateur (#120)", () => {
  it("watch : identifie la connexion, réponse (état puis journal) à l'émetteur seul", () => {
    const { dispatch, calls, replies } = setup({
      watch: (_w, agentId, send) => {
        send({ kind: "BrowserStateChanged", agentId, taskId: "t1", state: "active" });
        send({
          kind: "BrowserActionRecorded",
          agentId,
          taskId: "t1",
          entry: {
            actionId: "act-1",
            kind: "snapshot",
            url: "about:blank",
            outcome: "done",
            timestamp: 1,
          },
        });
        return "ok";
      },
    });
    dispatch("watch");
    expect(calls).toEqual(["watch c7 a1"]);
    expect(replies.map((r) => r.type)).toEqual(["browser.state", "browser.action"]);
  });

  it("watch au-delà de la limite : erreur à l'émetteur avec l'agent", () => {
    const { dispatch, replies } = setup({ watch: () => "limit_reached" });
    dispatch("watch");
    expect(replies).toEqual([
      expect.objectContaining({
        type: "error",
        agentId: "a1",
        message: expect.stringContaining("4"),
      }),
    ]);
  });

  it("unwatch : transmis avec la connexion, aucune réponse", () => {
    const { dispatch, calls, replies } = setup();
    dispatch("unwatch");
    expect(calls).toEqual(["unwatch c7 a1"]);
    expect(replies).toEqual([]);
  });

  it("stop : transmis, aucune réponse quand l'agent a un navigateur", async () => {
    const { dispatch, calls, replies } = setup();
    dispatch("stop");
    await Promise.resolve();
    expect(calls).toEqual(["stop a1"]);
    expect(replies).toEqual([]);
  });

  it("stop dont la fermeture échoue : erreur à l'émetteur, pas de rejet non géré (S4)", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    try {
      const { dispatch, replies } = setup({ stop: () => Promise.reject(new Error("boom")) });
      dispatch("stop");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
      expect(replies).toEqual([expect.objectContaining({ type: "error", agentId: "a1" })]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("stop d'un agent sans navigateur : erreur à l'émetteur", async () => {
    const { dispatch, replies } = setup({ stop: () => Promise.resolve(false) });
    dispatch("stop");
    await vi.waitFor(() =>
      expect(replies).toEqual([expect.objectContaining({ type: "error", agentId: "a1" })]),
    );
  });

  it.each(["takeover", "resume"] as const)(
    "%s : error « bientôt disponible », rien n'est exécuté",
    (action) => {
      const { dispatch, calls, replies } = setup();
      dispatch(action);
      expect(calls).toEqual([]);
      expect(replies).toEqual([
        { type: "error", agentId: "a1", message: expect.stringMatching(/bientôt disponible/) },
      ]);
    },
  );
});
