import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { agentChatRequest } from "../../testing/agent-chat-fixtures";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertAgentActionDeps,
  inertTaskMessageDeps,
  inertAgentChatDeps,
  inertBrowserDeps,
  inertClaudeLoginDeps,
  inertClaudeSignInDeps,
  inertConnectorDeps,
  inertDeliverableDeps,
  inertDiscoveryDeps,
  inertModelDeps,
  inertUpdateDeps,
} from "./testing/browser-deps";

function setup() {
  const calls: unknown[][] = [];
  const replies: BridgeEvent[] = [];
  const dispatcher = new CommandDispatcher({
    ...inertDiscoveryDeps,
    ...inertBrowserDeps,
    ...inertDeliverableDeps,
    ...inertModelDeps,
    ...inertClaudeSignInDeps,
    ...inertUpdateDeps,
    ...inertClaudeLoginDeps,
    ...inertAgentActionDeps,
    ...inertTaskMessageDeps,
    ...inertConnectorDeps,
    ...inertAgentChatDeps,
    logger: { info: () => {} },
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
    chatWithCeo: { execute: () => Promise.resolve(), reject: () => {}, cancel: () => {} },
    chatWithAgent: {
      execute: (connectionId, request, emit) => {
        calls.push(["execute", connectionId, request.requestId]);
        emit({ kind: "AgentChatDelta", requestId: "m1", seq: 0, text: "Bonjour" });
        emit({ kind: "AgentChatDone", requestId: "m1", text: "Bonjour", truncated: false });
        emit({ kind: "AgentChatFailed", requestId: "m1", reason: "timeout", message: "trop" });
        return Promise.resolve();
      },
      reject: (requestId) => {
        calls.push(["reject", requestId]);
      },
      cancel: (connectionId, requestId) => {
        calls.push(["cancel", connectionId, requestId]);
      },
    },
  });
  const send = (parsed: Parameters<CommandDispatcher["dispatch"]>[0], protocolVersion: number) =>
    dispatcher.dispatch(parsed, (event) => replies.push(event), {
      origin: "http://localhost:3000",
      connectionId: "c1",
      protocolVersion,
    });
  return { send, calls, replies };
}

const chat = { ok: true, command: { kind: "chatWithAgent", request: agentChatRequest() } } as const;

describe("CommandDispatcher : discussion avec un agent", () => {
  it("route vers le cas d'usage et répond au seul émetteur", () => {
    const { send, calls, replies } = setup();
    send(chat, 33);
    send({ ok: true, command: { kind: "cancelAgentChat", requestId: "m1" } }, 33);
    send(
      { ok: true, command: { kind: "chatWithAgentInvalid", requestId: "m2", message: "x" } },
      33,
    );
    expect(calls).toEqual([
      ["execute", "c1", "m1"],
      ["cancel", "c1", "m1"],
      ["reject", "m2"],
    ]);
    expect(replies.map((r) => r.type)).toEqual([
      "agent.chat_delta",
      "agent.chat_done",
      "agent.chat_failed",
    ]);
  });

  it("ignore la commande d'un site antérieur à la v33", () => {
    const { send, calls, replies } = setup();
    send(chat, 32);
    expect(calls).toEqual([]);
    expect(replies).toEqual([
      { type: "error", message: "type de commande inconnu", requestId: "m1" },
    ]);
  });
});
