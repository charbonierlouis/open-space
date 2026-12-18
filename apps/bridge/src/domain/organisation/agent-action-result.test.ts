import type { AgentAction, AgentActionResult } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { isResultForAction } from "./agent-action-result";

const task: AgentAction = { kind: "create_task", title: "Doc" };
const taskInWorkflow: AgentAction = { kind: "create_task", title: "Doc", workflowId: "w1" };
const create: AgentAction = {
  kind: "create_workflow",
  name: "n",
  description: "",
  steps: [],
  startStepId: "s1",
  maxLoops: 3,
};
const start: AgentAction = { kind: "start_workflow", workflowId: "w1", taskId: "t9" };

const created = (over: Record<string, unknown> = {}) =>
  ({
    kind: "create_task",
    taskId: "t9",
    taskStatus: "todo",
    officeId: "o1",
    ...over,
  }) as AgentActionResult;
const run = { runId: "r1", workflowId: "w1", agentId: "a2" };
const launched = (over: Record<string, unknown> = {}) =>
  created({ taskStatus: "in_progress", workflowRun: run, ...over });
const started = (over: Record<string, unknown> = {}) =>
  ({ kind: "start_workflow", ...run, taskId: "t9", ...over }) as AgentActionResult;

describe("isResultForAction — cohérence résultat / demande (#212, #213)", () => {
  it("create_task sans workflowId : todo ou backlog, sans workflowRun", () => {
    expect(isResultForAction(task, created())).toBe(true);
    expect(isResultForAction(task, created({ taskStatus: "backlog" }))).toBe(true);
    expect(isResultForAction(task, launched())).toBe(false);
    expect(isResultForAction(task, created({ workflowRun: run }))).toBe(false);
    expect(isResultForAction(task, created({ taskStatus: "in_progress" }))).toBe(false);
  });

  it("create_task avec workflowId : workflowRun de ce workflow et tâche en cours", () => {
    expect(isResultForAction(taskInWorkflow, launched())).toBe(true);
    expect(isResultForAction(taskInWorkflow, created())).toBe(false);
    expect(isResultForAction(taskInWorkflow, launched({ taskStatus: "todo" }))).toBe(false);
    expect(
      isResultForAction(taskInWorkflow, launched({ workflowRun: { ...run, workflowId: "w2" } })),
    ).toBe(false);
  });

  it("create_workflow : un workflowId rendu suffit", () => {
    const result = { kind: "create_workflow", workflowId: "w9" } as AgentActionResult;
    expect(isResultForAction(create, result)).toBe(true);
    expect(isResultForAction(create, created())).toBe(false);
  });

  it("start_workflow : taskId et workflowId égaux à la demande", () => {
    expect(isResultForAction(start, started())).toBe(true);
    expect(isResultForAction(start, started({ taskId: "t8" }))).toBe(false);
    expect(isResultForAction(start, started({ workflowId: "w2" }))).toBe(false);
    expect(isResultForAction(start, created())).toBe(false);
  });
});
