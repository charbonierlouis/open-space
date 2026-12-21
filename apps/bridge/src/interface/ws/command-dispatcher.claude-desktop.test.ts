import type { BridgeEvent } from "@open-space/shared/contracts";
import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { CommandDispatcher, type CommandDispatcherDeps } from "./command-dispatcher";
import {
  inertAgentActionDeps,
  inertBrowserDeps,
  inertClaudeLoginDeps,
  inertClaudeSignInDeps,
  inertConnectorDeps,
  inertDeliverableDeps,
  inertModelDeps,
  inertUpdateDeps,
} from "./testing/browser-deps";

function setup(over: Partial<CommandDispatcherDeps> = {}) {
  const calls: unknown[] = [];
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
    ...inertUpdateDeps,
    ...inertClaudeLoginDeps,
    ...inertAgentActionDeps,
    ...inertBrowserDeps,
    ...inertClaudeSignInDeps,
    ...inertDeliverableDeps,
    ...inertModelDeps,
    ...inertConnectorDeps,
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    chatWithCeo: { execute: () => Promise.resolve(), reject: () => {}, cancel: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
    discoverTools: {
      execute: () => Promise.resolve({ sources: [], entries: [], truncated: false }),
    },
    discoverClaudeDesktop: {
      execute: () => {
        calls.push("discover");
        return Promise.resolve({ state: "absent" as const });
      },
    },
    importDesktopConnector: {
      execute: (request) => {
        calls.push(["import", request]);
        return Promise.resolve({
          type: "connector.imported" as const,
          requestId: request.requestId,
          name: "youtube",
        });
      },
    },
    ...over,
  });
  const dispatch = (command: object, protocolVersion = PROTOCOL_VERSION) =>
    dispatcher.dispatch({ ok: true, command: command as never }, (event) => replies.push(event), {
      origin: "https://app.example",
      connectionId: "c1",
      protocolVersion,
    });
  return { dispatch, calls, replies };
}

describe("CommandDispatcher — import des connecteurs de Claude Desktop (#358, v29)", () => {
  it("discoverClaudeDesktop : réponse à l'émetteur", async () => {
    const { dispatch, calls, replies } = setup();
    dispatch({ kind: "discoverClaudeDesktop" });
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual(["discover"]);
    expect(replies).toEqual([{ type: "connectors.claude_desktop_discovered", state: "absent" }]);
  });

  it("discoverClaudeDesktop qui rejette : unreadable, jamais un texte d'erreur", async () => {
    const { dispatch, replies } = setup({
      discoverClaudeDesktop: { execute: () => Promise.reject(new Error("SECRET")) },
    });
    dispatch({ kind: "discoverClaudeDesktop" });
    await new Promise((r) => setTimeout(r, 0));
    expect(replies).toEqual([
      { type: "connectors.claude_desktop_discovered", state: "unreadable" },
    ]);
  });

  it("importDesktopConnector : requestId, entryId et origine transmis ; réponse à l'émetteur", async () => {
    const { dispatch, calls, replies } = setup();
    dispatch({ kind: "importDesktopConnector", requestId: "req-1", entryId: "abc" });
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([
      ["import", { requestId: "req-1", entryId: "abc", origin: "https://app.example" }],
    ]);
    expect(replies).toEqual([{ type: "connector.imported", requestId: "req-1", name: "youtube" }]);
  });

  it("importDesktopConnector qui rejette : connector.import_failed failed", async () => {
    const { dispatch, replies } = setup({
      importDesktopConnector: { execute: () => Promise.reject(new Error("SECRET")) },
    });
    dispatch({ kind: "importDesktopConnector", requestId: "req-1", entryId: "abc" });
    await new Promise((r) => setTimeout(r, 0));
    expect(replies).toEqual([
      { type: "connector.import_failed", requestId: "req-1", reason: "failed" },
    ]);
  });

  it("version négociée < 29 : error, rien lu ni écrit", async () => {
    const { dispatch, calls, replies } = setup();
    dispatch({ kind: "discoverClaudeDesktop" }, 28);
    dispatch({ kind: "importDesktopConnector", requestId: "req-1", entryId: "abc" }, 28);
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual([]);
    expect(replies).toEqual([
      { type: "error", message: "type de commande inconnu" },
      { type: "error", message: "type de commande inconnu", requestId: "req-1" },
    ]);
  });
});
