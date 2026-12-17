import { describe, expect, it } from "vitest";
import { toBridgeEvent } from "./event-mapper";

describe("toBridgeEvent — AgentActionRequested (#212)", () => {
  it("→ agent.action (tâche source, tentative, agent demandeur, action)", () => {
    expect(
      toBridgeEvent({
        kind: "AgentActionRequested",
        requestId: "req-1",
        taskId: "t1",
        attemptId: "at1",
        agentId: "a1",
        action: { kind: "create_task", title: "Doc", agentId: "a2" },
      }),
    ).toEqual({
      type: "agent.action",
      requestId: "req-1",
      taskId: "t1",
      attemptId: "at1",
      agentId: "a1",
      action: { kind: "create_task", title: "Doc", agentId: "a2" },
    });
  });
});
