import {
  MAX_ORGANISATION_FIELD_LENGTH,
  MAX_ORGANISATION_WORKFLOWS,
  MAX_WORKFLOW_DESCRIPTION_LENGTH,
  MAX_WORKFLOW_STEPS,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const AGENT = {
  id: "a1",
  name: "Ada",
  systemPrompt: "Tu es développeuse.",
  allowedTools: ["Read"],
  toolApproval: "ask_always",
  model: "",
};
const workflow = (over: Record<string, unknown> = {}) => ({
  workflowId: "w1",
  name: "Revue",
  description: "Écrire puis relire",
  stepCount: 2,
  agentIds: ["a1", "a2"],
  needsRepair: false,
  ...over,
});
const WORKFLOWS = {
  catalog: [workflow()],
  truncated: false,
  remainingWorkflowCreations: 2,
  remainingWorkflowStarts: 5,
};
const ORGANISATION = {
  offices: [{ officeId: "o1", name: "Produit" }],
  team: [
    { agentId: "a1", name: "Ada", role: "Dév", officeId: "o1" },
    { agentId: "a2", name: "Bob", role: "", officeId: "o1" },
  ],
  sourceDepth: 0,
  remainingTaskCreations: 3,
  workflows: WORKFLOWS,
};
const assign = (organisation: unknown) =>
  JSON.stringify({
    type: "task.assign",
    taskId: "t",
    attemptId: "at-1",
    agent: AGENT,
    workingDirectory: "projet",
    prompt: "p",
    organisation,
  });
const withWorkflows = (over: Record<string, unknown>) => ({
  ...ORGANISATION,
  workflows: { ...WORKFLOWS, ...over },
});
const rejected = (organisation: unknown) =>
  expect(parseAppCommand(assign(organisation))).toMatchObject({
    ok: false,
    taskId: "t",
    error: expect.stringMatching(/organisation.*workflows|workflows/),
  });

describe("parseAppCommand — task.assign.organisation.workflows (#213, v24)", () => {
  it("traduit le catalogue et les budgets (champs superflus retirés)", () => {
    const parsed = parseAppCommand(
      assign({
        ...ORGANISATION,
        workflows: { ...WORKFLOWS, extra: 1, catalog: [workflow({ x: 2 })] },
      }),
    );
    expect(parsed).toMatchObject({
      ok: true,
      command: { kind: "assign", command: { organisation: { workflows: WORKFLOWS } } },
    });
  });

  it("sans workflows : aucune clé workflows dans le contexte", () => {
    const without = { ...ORGANISATION, workflows: undefined };
    const parsed = parseAppCommand(assign(without));
    expect(parsed).toMatchObject({ ok: true });
    expect(JSON.stringify(parsed)).not.toContain("workflows");
  });

  it("accepte un catalogue vide, tronqué, et des budgets à zéro", () => {
    expect(
      parseAppCommand(
        assign(
          withWorkflows({
            catalog: [],
            truncated: true,
            remainingWorkflowCreations: 0,
            remainingWorkflowStarts: 0,
          }),
        ),
      ),
    ).toMatchObject({ ok: true });
  });

  it("accepte exactement les bornes (50 workflows, 20 étapes, textes de 255, description de 500)", () => {
    const catalog = Array.from({ length: MAX_ORGANISATION_WORKFLOWS }, (_, i) =>
      workflow({
        workflowId: `w${i}`,
        name: "n".repeat(MAX_ORGANISATION_FIELD_LENGTH),
        description: "d".repeat(MAX_WORKFLOW_DESCRIPTION_LENGTH),
        stepCount: MAX_WORKFLOW_STEPS,
      }),
    );
    expect(parseAppCommand(assign(withWorkflows({ catalog })))).toMatchObject({ ok: true });
  });

  it.each([
    ["workflows non objet", "x"],
    ["catalogue non tableau", { ...WORKFLOWS, catalog: "x" }],
    [
      "plus de 50 workflows",
      {
        ...WORKFLOWS,
        catalog: Array.from({ length: MAX_ORGANISATION_WORKFLOWS + 1 }, (_, i) =>
          workflow({ workflowId: `w${i}` }),
        ),
      },
    ],
    ["workflowId en double", { ...WORKFLOWS, catalog: [workflow(), workflow()] }],
    ["workflow non objet", { ...WORKFLOWS, catalog: [3] }],
    ["workflowId vide", { ...WORKFLOWS, catalog: [workflow({ workflowId: "" })] }],
    ["nom vide", { ...WORKFLOWS, catalog: [workflow({ name: "" })] }],
    [
      "nom trop long",
      {
        ...WORKFLOWS,
        catalog: [workflow({ name: "n".repeat(MAX_ORGANISATION_FIELD_LENGTH + 1) })],
      },
    ],
    ["description non textuelle", { ...WORKFLOWS, catalog: [workflow({ description: 3 })] }],
    [
      "description trop longue",
      {
        ...WORKFLOWS,
        catalog: [workflow({ description: "d".repeat(MAX_WORKFLOW_DESCRIPTION_LENGTH + 1) })],
      },
    ],
    ["stepCount 0", { ...WORKFLOWS, catalog: [workflow({ stepCount: 0, agentIds: [] })] }],
    ["stepCount fractionnaire", { ...WORKFLOWS, catalog: [workflow({ stepCount: 1.5 })] }],
    [
      "stepCount > 20",
      { ...WORKFLOWS, catalog: [workflow({ stepCount: MAX_WORKFLOW_STEPS + 1 })] },
    ],
    ["agentIds non tableau", { ...WORKFLOWS, catalog: [workflow({ agentIds: "a1" })] }],
    ["agentIds hors de l'équipe", { ...WORKFLOWS, catalog: [workflow({ agentIds: ["zz"] })] }],
    ["agentIds en double", { ...WORKFLOWS, catalog: [workflow({ agentIds: ["a1", "a1"] })] }],
    [
      "plus d'agents que d'étapes",
      { ...WORKFLOWS, catalog: [workflow({ stepCount: 1, agentIds: ["a1", "a2"] })] },
    ],
    ["needsRepair non booléen", { ...WORKFLOWS, catalog: [workflow({ needsRepair: "non" })] }],
    ["truncated non booléen", { ...WORKFLOWS, truncated: "oui" }],
    ["budget de créations > 2", { ...WORKFLOWS, remainingWorkflowCreations: 3 }],
    ["budget de créations négatif", { ...WORKFLOWS, remainingWorkflowCreations: -1 }],
    ["budget de lancements > 5", { ...WORKFLOWS, remainingWorkflowStarts: 6 }],
    ["budget de lancements fractionnaire", { ...WORKFLOWS, remainingWorkflowStarts: 1.5 }],
    ["budget non numérique", { ...WORKFLOWS, remainingWorkflowStarts: "5" }],
  ])("%s : error avec taskId, aucune session", (_n, workflows) => {
    rejected({ ...ORGANISATION, workflows });
  });
});

const run = { runId: "r1", workflowId: "w1", agentId: "a2" };
const task = (over: Record<string, unknown> = {}) => ({
  kind: "create_task",
  taskId: "t9",
  taskStatus: "todo",
  officeId: "o1",
  ...over,
});
const done = (result: unknown) =>
  JSON.stringify({
    type: "agent.action_result",
    requestId: "req-1",
    outcome: { status: "done", result },
  });

describe("parseAppCommand — agent.action_result de workflow (#213)", () => {
  it("traduit un workflow créé (superflu retiré)", () => {
    expect(parseAppCommand(done({ kind: "create_workflow", workflowId: "w9", extra: 1 }))).toEqual({
      ok: true,
      command: {
        kind: "agentActionResult",
        requestId: "req-1",
        outcome: { status: "done", result: { kind: "create_workflow", workflowId: "w9" } },
      },
    });
  });

  it("traduit un workflow lancé", () => {
    expect(
      parseAppCommand(done({ kind: "start_workflow", ...run, taskId: "t9", extra: 1 })),
    ).toEqual({
      ok: true,
      command: {
        kind: "agentActionResult",
        requestId: "req-1",
        outcome: {
          status: "done",
          result: { kind: "start_workflow", ...run, taskId: "t9" },
        },
      },
    });
  });

  it("traduit une tâche créée et lancée (en cours, avec workflowRun)", () => {
    const result = task({ taskStatus: "in_progress", workflowRun: run });
    expect(parseAppCommand(done({ ...result, extra: 1 }))).toEqual({
      ok: true,
      command: {
        kind: "agentActionResult",
        requestId: "req-1",
        outcome: { status: "done", result },
      },
    });
  });

  it("une tâche sans workflowRun garde la forme de #212 (aucune clé workflowRun)", () => {
    expect(JSON.stringify(parseAppCommand(done(task())))).not.toContain("workflowRun");
  });

  it.each([
    ["create_workflow sans workflowId", { kind: "create_workflow" }],
    ["create_workflow workflowId vide", { kind: "create_workflow", workflowId: "" }],
    [
      "create_workflow workflowId trop long",
      { kind: "create_workflow", workflowId: "w".repeat(MAX_ORGANISATION_FIELD_LENGTH + 1) },
    ],
    [
      "start_workflow sans runId",
      { kind: "start_workflow", ...run, runId: undefined, taskId: "t9" },
    ],
    ["start_workflow sans taskId", { kind: "start_workflow", ...run }],
    ["start_workflow agentId vide", { kind: "start_workflow", ...run, agentId: "", taskId: "t9" }],
    [
      "start_workflow workflowId non textuel",
      { kind: "start_workflow", ...run, workflowId: 3, taskId: "t9" },
    ],
    ["in_progress sans workflowRun", task({ taskStatus: "in_progress" })],
    ["workflowRun avec todo", task({ workflowRun: run })],
    ["workflowRun avec backlog", task({ taskStatus: "backlog", workflowRun: run })],
    ["workflowRun non objet", task({ taskStatus: "in_progress", workflowRun: "r1" })],
    [
      "workflowRun sans runId",
      task({ taskStatus: "in_progress", workflowRun: { ...run, runId: "" } }),
    ],
    [
      "workflowRun agentId trop long",
      task({
        taskStatus: "in_progress",
        workflowRun: { ...run, agentId: "a".repeat(MAX_ORGANISATION_FIELD_LENGTH + 1) },
      }),
    ],
    ["taskStatus hors todo/backlog/in_progress", task({ taskStatus: "done" })],
  ])("%s : error avec requestId", (_n, result) => {
    expect(parseAppCommand(done(result))).toMatchObject({
      ok: false,
      requestId: "req-1",
      error: expect.stringMatching(/agent\.action_result/),
    });
  });

  it.each(["unknown_workflow", "workflow_not_launchable", "task_not_launchable"])(
    "accepte le nouveau code de refus %s",
    (code) => {
      expect(
        parseAppCommand(
          JSON.stringify({
            type: "agent.action_result",
            requestId: "req-1",
            outcome: { status: "refused", code, message: "non" },
          }),
        ),
      ).toMatchObject({ ok: true, command: { outcome: { status: "refused", code } } });
    },
  );
});
