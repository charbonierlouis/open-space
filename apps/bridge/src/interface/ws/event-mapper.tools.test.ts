import { describe, expect, it } from "vitest";
import { toBridgeEvent } from "./event-mapper";

describe("toBridgeEvent — outils (#117)", () => {
  it("ToolStatusChanged → tool.status (à plat, message facultatif)", () => {
    expect(
      toBridgeEvent({ kind: "ToolStatusChanged", report: { toolId: "slack", status: "linked" } }),
    ).toEqual({ type: "tool.status", toolId: "slack", status: "linked" });
    expect(
      toBridgeEvent({
        kind: "ToolStatusChanged",
        report: { toolId: "slack", status: "unreachable", message: "injoignable" },
      }),
    ).toEqual({
      type: "tool.status",
      toolId: "slack",
      status: "unreachable",
      message: "injoignable",
    });
  });

  it("TaskStarted porte unavailableTools seulement s'il y en a", () => {
    const base = { kind: "TaskStarted", taskId: "t", agentId: "a", attemptId: "at" } as const;
    expect(toBridgeEvent(base)).toEqual({
      type: "task.started",
      taskId: "t",
      agentId: "a",
      attemptId: "at",
    });
    expect(
      toBridgeEvent({ ...base, unavailableTools: [{ toolId: "slack", status: "unlinked" }] }),
    ).toEqual({
      type: "task.started",
      taskId: "t",
      agentId: "a",
      attemptId: "at",
      unavailableTools: [{ toolId: "slack", status: "unlinked" }],
    });
  });

  it("recopie champ par champ : aucun champ superflu ne traverse (pas de secret)", () => {
    const event = toBridgeEvent({
      kind: "ToolStatusChanged",
      report: { toolId: "a", status: "linked", secret: "x" } as never,
    });
    expect(JSON.stringify(event)).not.toContain("secret");
  });
});
