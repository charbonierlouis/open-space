import { MAX_EVENT_TEXT_LENGTH, MAX_PERMISSION_TITLE_LENGTH } from "@open-space/shared/contracts";
import type { TaskUsage } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { DomainEvent } from "../../domain/events";
import { toBridgeEvent } from "./event-mapper";

const usage: TaskUsage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 3,
  cacheCreationInputTokens: 4,
  costUsd: 0.5,
  durationMs: 10,
  numTurns: 2,
};

const one = toBridgeEvent;

describe("toBridgeEvent — sessions", () => {
  it("TaskStarted → task.started", () => {
    expect(one({ kind: "TaskStarted", taskId: "t1", agentId: "a1" })).toEqual({
      type: "task.started",
      taskId: "t1",
      agentId: "a1",
    });
  });

  it("TaskRejected → task.rejected", () => {
    expect(
      one({
        kind: "TaskRejected",
        taskId: "t1",
        agentId: "a1",
        reason: "agent_busy",
        message: "m",
      }),
    ).toEqual({
      type: "task.rejected",
      taskId: "t1",
      agentId: "a1",
      reason: "agent_busy",
      message: "m",
    });
  });

  it("TaskCompleted → task.completed ; résultat long tronqué avec truncated", () => {
    expect(
      one({ kind: "TaskCompleted", taskId: "t1", agentId: "a1", result: "ok", usage }),
    ).toEqual({
      type: "task.completed",
      taskId: "t1",
      agentId: "a1",
      result: "ok",
      truncated: false,
      usage,
    });
    const long = one({
      kind: "TaskCompleted",
      taskId: "t1",
      agentId: "a1",
      result: "x".repeat(MAX_EVENT_TEXT_LENGTH + 5),
      usage,
    });
    expect(long).toMatchObject({ type: "task.completed", truncated: true });
    expect(long.type === "task.completed" && long.result).toHaveLength(MAX_EVENT_TEXT_LENGTH);
  });

  it("TaskFailed → task.failed ; message tronqué, consommation seulement si présente", () => {
    const without = one({
      kind: "TaskFailed",
      taskId: "t1",
      agentId: "a1",
      reason: "interrupted",
      message: "m",
    });
    expect(without).toEqual({
      type: "task.failed",
      taskId: "t1",
      agentId: "a1",
      reason: "interrupted",
      message: "m",
    });
    expect(without).not.toHaveProperty("usage");
    const withUsage = one({
      kind: "TaskFailed",
      taskId: "t1",
      agentId: "a1",
      reason: "max_turns",
      message: "y".repeat(MAX_EVENT_TEXT_LENGTH + 1),
      usage,
    });
    expect(withUsage).toMatchObject({ usage });
    expect(withUsage.type === "task.failed" && withUsage.message).toHaveLength(
      MAX_EVENT_TEXT_LENGTH,
    );
  });

  it("AgentActivityChanged → agent.status (taskId et detail seulement s'ils existent)", () => {
    expect(one({ kind: "AgentActivityChanged", agentId: "a1", activity: "idle" })).toEqual({
      type: "agent.status",
      agentId: "a1",
      activity: "idle",
    });
    expect(
      one({
        kind: "AgentActivityChanged",
        agentId: "a1",
        taskId: "t1",
        activity: "reading",
        detail: "Lit a.txt",
      }),
    ).toEqual({
      type: "agent.status",
      agentId: "a1",
      taskId: "t1",
      activity: "reading",
      detail: "Lit a.txt",
    });
  });

  it("AgentActivityChanged waiting_permission : detail = titre de la demande (tronqué)", () => {
    const status = one({
      kind: "AgentActivityChanged",
      agentId: "a1",
      taskId: "t1",
      activity: "waiting_permission",
      waitingFor: { tool: "Bash", input: { command: "ls -la" } },
    });
    expect(status).toMatchObject({ activity: "waiting_permission", detail: "Exécuter : ls -la" });
    const long = one({
      kind: "AgentActivityChanged",
      agentId: "a1",
      taskId: "t1",
      activity: "waiting_permission",
      waitingFor: { tool: "Bash", input: { command: "z".repeat(1000) } },
    });
    expect(long.type === "agent.status" && long.detail).toHaveLength(MAX_PERMISSION_TITLE_LENGTH);
  });

  it("AgentSpoke → agent.message avec truncated", () => {
    expect(one({ kind: "AgentSpoke", agentId: "a1", taskId: "t1", text: "salut" })).toEqual({
      type: "agent.message",
      agentId: "a1",
      taskId: "t1",
      text: "salut",
      truncated: false,
    });
    expect(
      one({
        kind: "AgentSpoke",
        agentId: "a1",
        taskId: "t1",
        text: "x".repeat(MAX_EVENT_TEXT_LENGTH + 1),
      }),
    ).toMatchObject({ truncated: true });
  });

  it("ToolUsed → agent.tool_use : entrée tronquée en profondeur, références circulaires neutralisées", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(
      one({
        kind: "ToolUsed",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u1",
        tool: "Read",
        input: { a: "b" },
      }),
    ).toEqual({
      type: "agent.tool_use",
      agentId: "a1",
      taskId: "t1",
      toolUseId: "u1",
      tool: "Read",
      input: { a: "b" },
      truncated: false,
    });
    expect(
      one({
        kind: "ToolUsed",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u1",
        tool: "Write",
        input: { content: "x".repeat(MAX_EVENT_TEXT_LENGTH + 1), circular },
      }),
    ).toMatchObject({ truncated: true, input: { circular: { self: "[circulaire]" } } });
  });

  it("ToolResultReceived → agent.tool_result avec truncated", () => {
    expect(
      one({
        kind: "ToolResultReceived",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u1",
        isError: true,
        content: "refusé",
      }),
    ).toEqual({
      type: "agent.tool_result",
      agentId: "a1",
      taskId: "t1",
      toolUseId: "u1",
      isError: true,
      content: "refusé",
      truncated: false,
    });
    expect(
      one({
        kind: "ToolResultReceived",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u1",
        isError: false,
        content: "x".repeat(MAX_EVENT_TEXT_LENGTH + 1),
      }),
    ).toMatchObject({ truncated: true });
  });

  it("InterruptRejected → error avec agentId", () => {
    expect(one({ kind: "InterruptRejected", agentId: "a1" })).toEqual({
      type: "error",
      message: "l'agent a1 n'a aucune tâche en cours",
      agentId: "a1",
    });
  });
});

describe("toBridgeEvent — permissions", () => {
  const requested = (
    over: Partial<Extract<DomainEvent, { kind: "PermissionRequested" }>> = {},
  ): DomainEvent => ({
    kind: "PermissionRequested",
    requestId: "r1",
    agentId: "a1",
    taskId: "t1",
    toolUseId: "u1",
    tool: "Bash",
    input: { command: "ls" },
    expiresAt: 4242,
    ...over,
  });

  it("PermissionRequested → permission.request avec titre, détail et échéance", () => {
    expect(one(requested())).toEqual({
      type: "permission.request",
      requestId: "r1",
      agentId: "a1",
      taskId: "t1",
      toolUseId: "u1",
      tool: "Bash",
      title: "Exécuter : ls",
      detail: "ls",
      input: { command: "ls" },
      truncated: false,
      expiresAt: 4242,
    });
  });

  it("PermissionRequested : sans détail ni raison, pas de champ detail ; raison du SDK en dernier recours", () => {
    const bare = one(requested({ tool: "WebFetch", input: {} }));
    expect(bare).not.toHaveProperty("detail");
    expect(
      one(requested({ tool: "WebFetch", input: {}, decisionReason: "pourquoi" })),
    ).toMatchObject({
      detail: "pourquoi",
    });
  });

  it("PermissionRequested : truncated si l'entrée, le titre ou le détail sont coupés", () => {
    expect(
      one(requested({ input: { command: "ls", x: "x".repeat(MAX_EVENT_TEXT_LENGTH + 1) } })),
    ).toMatchObject({
      truncated: true,
    });
    expect(one(requested({ input: { command: "c".repeat(1000) } }))).toMatchObject({
      truncated: true,
    });
  });

  it("PermissionResolved → permission.resolved", () => {
    expect(
      one({
        kind: "PermissionResolved",
        requestId: "r1",
        agentId: "a1",
        taskId: "t1",
        outcome: "timeout",
      }),
    ).toEqual({
      type: "permission.resolved",
      requestId: "r1",
      agentId: "a1",
      taskId: "t1",
      outcome: "timeout",
    });
  });
});
