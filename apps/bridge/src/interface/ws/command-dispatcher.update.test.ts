import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { UpdateStatus } from "../../domain/update/update-status";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertBrowserDeps,
  inertLoggerDeps,
  inertClaudeSignInDeps,
  inertClaudeLoginDeps,
  inertDeliverableDeps,
  inertAgentChatDeps,
  inertModelDeps,
  inertDiscoveryDeps,
  inertConnectorDeps,
  inertAgentActionDeps,
  inertTaskMessageDeps,
} from "./testing/browser-deps";

function setup(statuses: UpdateStatus[]) {
  const calls: boolean[] = [];
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
    ...inertDiscoveryDeps,
    ...inertConnectorDeps,
    ...inertLoggerDeps,
    ...inertBrowserDeps,
    ...inertDeliverableDeps,
    ...inertAgentChatDeps,
    ...inertModelDeps,
    ...inertClaudeSignInDeps,
    ...inertAgentActionDeps,
    ...inertTaskMessageDeps,
    ...inertClaudeLoginDeps,
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    chatWithCeo: { execute: () => Promise.resolve(), reject: () => {}, cancel: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
    updateBridge: {
      execute: (force, reply) => {
        calls.push(force);
        for (const status of statuses) reply(status);
        return Promise.resolve();
      },
    },
  });
  const send = async (protocolVersion: number | undefined, force = false) => {
    dispatcher.dispatch(
      { ok: true, command: { kind: "update", requestId: "r1", force } },
      (event) => replies.push(event),
      {
        origin: "http://localhost:3000",
        connectionId: "c1",
        ...(protocolVersion === undefined ? {} : { protocolVersion }),
      },
    );
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { send, calls, replies };
}

describe("CommandDispatcher — bridge.update (#155)", () => {
  it("répond à l'émetteur par bridge.update_status, avec le requestId de la demande", async () => {
    const { send, calls, replies } = setup([
      { state: "checking" },
      { state: "downloading", percent: 40 },
      { state: "busy", runningAgents: 2 },
      { state: "installing", version: "1.2.3" },
    ]);
    await send(13, true);
    expect(calls).toEqual([true]);
    expect(replies).toEqual([
      { type: "bridge.update_status", requestId: "r1", state: "checking" },
      { type: "bridge.update_status", requestId: "r1", state: "downloading", percent: 40 },
      { type: "bridge.update_status", requestId: "r1", state: "busy", runningAgents: 2 },
      { type: "bridge.update_status", requestId: "r1", state: "installing", version: "1.2.3" },
    ]);
  });

  it("version négociée antérieure à 13 : error, comme pour une commande inconnue, rien n'est lancé", async () => {
    const { send, calls, replies } = setup([{ state: "checking" }]);
    await send(12);
    expect(calls).toEqual([]);
    expect(replies).toEqual([expect.objectContaining({ type: "error", requestId: "r1" })]);
  });
});
