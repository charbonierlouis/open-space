import type { BridgeEvent } from "@open-space/shared/contracts";
import { AGENT_ACTIONS_PROTOCOL_VERSION, PROTOCOL_VERSION } from "@open-space/shared/domain";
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
