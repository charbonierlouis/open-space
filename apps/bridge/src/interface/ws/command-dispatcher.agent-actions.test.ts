import type { BridgeEvent } from "@open-space/shared/contracts";
import { AGENT_ACTIONS_PROTOCOL_VERSION, type AgentActionOutcome } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertBrowserDeps,
  inertLoggerDeps,
  inertClaudeSignInDeps,
  inertDeliverableDeps,
  inertAgentChatDeps,
  inertDiscoveryDeps,
  inertModelDeps,
  inertConnectorDeps,
  inertUpdateDeps,
  inertClaudeLoginDeps,
  inertAgentActionDeps,
  inertTaskMessageDeps,
} from "./testing/browser-deps";

const OUTCOME: AgentActionOutcome = {
  status: "done",
  result: { kind: "create_task", taskId: "t9", taskStatus: "todo", officeId: "o1" },
};

function setup(answer: "accepted" | "ignored" | "invalid" | "unsupported") {
  const calls: unknown[][] = [];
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
    ...inertModelDeps,
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    chatWithCeo: { execute: () => Promise.resolve(), reject: () => {}, cancel: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
    agentActions: {
      answer: (connectionId, requestId, outcome, protocolVersion) => {
        calls.push([connectionId, requestId, outcome, protocolVersion]);
        return answer;
      },
    },
  });
  const send = (protocolVersion?: number) =>
    dispatcher.dispatch(
      { ok: true, command: { kind: "agentActionResult", requestId: "req-1", outcome: OUTCOME } },
      (event) => replies.push(event),
      {
        origin: "http://localhost:3000",
        connectionId: "c7",
        ...(protocolVersion === undefined ? {} : { protocolVersion }),
      },
    );
  return { calls, replies, send };
}

describe("CommandDispatcher — agent.action_result (#212)", () => {
  it("transmet la réponse avec la connexion émettrice, sans réponse en retour", () => {
    const { calls, replies, send } = setup("accepted");
    send(AGENT_ACTIONS_PROTOCOL_VERSION);
    expect(calls).toEqual([["c7", "req-1", OUTCOME, AGENT_ACTIONS_PROTOCOL_VERSION]]);
    expect(replies).toEqual([]);
  });

  it("requestId inconnu ou déjà résolu : ignoré, sans erreur", () => {
    const { replies, send } = setup("ignored");
    send(AGENT_ACTIONS_PROTOCOL_VERSION);
    expect(replies).toEqual([]);
  });

  it("résultat d'une autre sorte que la demande : error avec requestId", () => {
    const { replies, send } = setup("invalid");
    send(AGENT_ACTIONS_PROTOCOL_VERSION);
    expect(replies).toEqual([
      { type: "error", message: expect.stringMatching(/agent\.action_result/), requestId: "req-1" },
    ]);
  });

  it("version négociée < 23 : error avec requestId, rien n'est transmis", () => {
    const { calls, replies, send } = setup("accepted");
    send(AGENT_ACTIONS_PROTOCOL_VERSION - 1);
    expect(calls).toEqual([]);
    expect(replies).toEqual([
      { type: "error", message: "type de commande inconnu", requestId: "req-1" },
    ]);
  });

  it("la version négociée est transmise au bureau des actions (réponse jugée selon la demande)", () => {
    const { calls, send } = setup("accepted");
    send(24);
    expect(calls[0]?.[3]).toBe(24);
  });

  it("réponse d'une connexion trop ancienne pour l'action demandée : error avec requestId", () => {
    const { replies, send } = setup("unsupported");
    send(AGENT_ACTIONS_PROTOCOL_VERSION);
    expect(replies).toEqual([
      {
        type: "error",
        message: expect.stringMatching(/agent\.action_result.*version/),
        requestId: "req-1",
      },
    ]);
  });
});
