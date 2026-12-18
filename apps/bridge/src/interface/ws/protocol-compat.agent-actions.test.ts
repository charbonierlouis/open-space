import type { BridgeEvent } from "@open-space/shared/contracts";
import {
  AGENT_ACTIONS_PROTOCOL_VERSION,
  AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { adaptForProtocol } from "./protocol-compat";

const action: BridgeEvent = {
  type: "agent.action",
  requestId: "req-1",
  taskId: "t1",
  attemptId: "at1",
  agentId: "a1",
  action: { kind: "create_task", title: "Doc" },
};

describe("adaptForProtocol — agent.action (#212)", () => {
  it("envoyé à partir de la version 23, jamais en dessous", () => {
    expect(adaptForProtocol(action, AGENT_ACTIONS_PROTOCOL_VERSION)).toBe(action);
    expect(adaptForProtocol(action, PROTOCOL_VERSION)).toBe(action);
    expect(adaptForProtocol(action, AGENT_ACTIONS_PROTOCOL_VERSION - 1)).toBeNull();
    expect(adaptForProtocol(action, 12)).toBeNull();
  });
});

const withAction = (act: Extract<BridgeEvent, { type: "agent.action" }>["action"]): BridgeEvent =>
  ({
    ...action,
    action: act,
  }) as BridgeEvent;

describe("adaptForProtocol — agent.action de workflow (#213)", () => {
  const V24 = AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION;
  const creation = withAction({
    kind: "create_workflow",
    name: "n",
    description: "",
    steps: [],
    startStepId: "s1",
    maxLoops: 3,
  });
  const start = withAction({ kind: "start_workflow", workflowId: "w1", taskId: "t9" });
  const taskInWorkflow = withAction({ kind: "create_task", title: "Doc", workflowId: "w1" });

  it.each([
    ["create_workflow", creation],
    ["start_workflow", start],
    ["create_task avec workflowId", taskInWorkflow],
  ])("%s : envoyé à partir de la version 24, jamais en dessous", (_n, event) => {
    expect(adaptForProtocol(event, V24)).toBe(event);
    expect(adaptForProtocol(event, PROTOCOL_VERSION)).toBe(event);
    expect(adaptForProtocol(event, V24 - 1)).toBeNull();
    expect(adaptForProtocol(event, AGENT_ACTIONS_PROTOCOL_VERSION)).toBeNull();
    expect(adaptForProtocol(event, 12)).toBeNull();
  });

  it("create_task sans workflowId reste envoyé en version 23", () => {
    expect(adaptForProtocol(action, AGENT_ACTIONS_PROTOCOL_VERSION)).toBe(action);
  });
});
