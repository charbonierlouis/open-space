import type { BridgeEvent, ModelAvailability } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertBrowserDeps,
  inertLoggerDeps,
  inertClaudeSignInDeps,
  inertDeliverableDeps,
  inertAgentChatDeps,
  inertConnectorDeps,
  inertUpdateDeps,
  inertClaudeLoginDeps,
  inertAgentActionDeps,
  inertTaskMessageDeps,
  inertDiscoveryDeps,
} from "./testing/browser-deps";

function setup(answer: Promise<ModelAvailability>) {
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
    ...inertDiscoveryDeps,
    ...inertUpdateDeps,
    ...inertClaudeLoginDeps,
    ...inertAgentActionDeps,
    ...inertTaskMessageDeps,
    ...inertConnectorDeps,
    ...inertLoggerDeps,
    ...inertBrowserDeps,
    ...inertClaudeSignInDeps,
    ...inertDeliverableDeps,
    ...inertAgentChatDeps,
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    chatWithCeo: { execute: () => Promise.resolve(), reject: () => {}, cancel: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
    checkModels: { execute: () => answer },
  });
  return { dispatcher, replies };
}

describe("CommandDispatcher — models.check (#125)", () => {
  it("répond models.checked à l'émetteur seul (reply), sans autre champ", async () => {
    const { dispatcher, replies } = setup(
      Promise.resolve({ status: "known", available: ["haiku"] }),
    );
    dispatcher.dispatch({ ok: true, command: { kind: "checkModels" } }, (e) => replies.push(e));
    await new Promise((r) => setTimeout(r, 0));
    expect(replies).toEqual([
      { type: "models.checked", models: { status: "known", available: ["haiku"] } },
    ]);
  });

  it("répond unknown si CheckModels rejette (aucun rejet non géré)", async () => {
    const { dispatcher, replies } = setup(Promise.reject(new Error("boom")));
    dispatcher.dispatch({ ok: true, command: { kind: "checkModels" } }, (e) => replies.push(e));
    await new Promise((r) => setTimeout(r, 0));
    expect(replies).toEqual([{ type: "models.checked", models: { status: "unknown" } }]);
  });
});
