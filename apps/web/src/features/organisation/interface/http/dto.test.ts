import { describe, expect, it } from "vitest";
import {
  activityFixture,
  agentFixture,
  assignmentFixture,
  officeFixture,
  taskFixture,
  toolFixture,
  workflowFixture,
  workflowRunFixture,
} from "../../../../testing/organisation-fixtures";
import type { AppCommand } from "@open-space/shared/contracts";
import type { TaskAssignment } from "../../domain/dispatch";
import {
  activityDto,
  agentDto,
  assignmentDto,
  officeDto,
  slotDto,
  taskDto,
  toolDto,
  workflowDto,
  workflowRunDto,
} from "./dto";

type AssignCommand = Extract<AppCommand, { type: "task.assign" }>;

describe("DTO JSON", () => {
  it("expose un bureau avec horodatages en ms", () => {
    expect(officeDto(officeFixture({ createdAt: 5, updatedAt: 9 }))).toEqual({
      id: "office-1",
      kind: "standard",
      name: "Open Space",
      workingDirectory: "open-space",
      seats: 3,
      slot: { x: 0, y: 0 },
      ambiance: "light_wood",
      toolAccess: { mode: "inherit" },
      guidelines: [],
      createdAt: 5,
      updatedAt: 9,
    });
  });

  it("expose l'accès aux outils d'un bureau et d'un agent (copie des identifiants)", () => {
    const access = { mode: "explicit", toolIds: ["a", "b"] } as const;
    const office = officeDto(officeFixture({ toolAccess: access }));
    expect(office.toolAccess).toEqual(access);
    expect(office.toolAccess).not.toBe(access);
    const agent = agentDto(agentFixture({ toolAccess: access }));
    expect(agent.toolAccess).toEqual(access);
    expect(agent.toolAccess).not.toBe(access);
  });

  it("expose les consignes d'un bureau, champ par champ (copie, #445)", () => {
    const guideline = { id: "g-1", text: "TDD obligatoire", interne: "non" };
    const office = officeFixture({ guidelines: [guideline] });
    expect(officeDto(office).guidelines).toEqual([{ id: "g-1", text: "TDD obligatoire" }]);
    expect(officeDto(office).guidelines[0]).not.toBe(guideline);
  });

  it("expose un outil : seulement les champs renseignés, jamais de null", () => {
    expect(toolDto(toolFixture())).toEqual({
      id: "docs",
      kind: "plugin",
      name: "Documentation",
      path: "plugins/docs",
    });
    expect(toolDto({ id: "browser", kind: "browser", name: "Navigateur" })).toEqual({
      id: "browser",
      kind: "browser",
      name: "Navigateur",
    });
    expect(toolDto({ id: "p", kind: "plugin", name: "P", path: "plugins/p" })).toEqual({
      id: "p",
      kind: "plugin",
      name: "P",
      path: "plugins/p",
    });
  });

  it("expose un emplacement { x, y } (copie, aucun autre champ)", () => {
    const slot = { x: 2, y: -1, extra: true } as { x: number; y: number };
    expect(slotDto(slot)).toEqual({ x: 2, y: -1 });
  });

  it("expose un agent (outils copiés, apparence)", () => {
    expect(agentDto(agentFixture())).toEqual({
      id: "agent-1",
      kind: "hired",
      profileId: null,
      name: "Ada",
      role: "Développeuse",
      systemPrompt: "Tu es Ada.",
      allowedTools: ["Read", "Grep"],
      toolApproval: "auto_read_only",
      model: "",
      officeId: "office-1",
      appearance: { color: "#aabbcc" },
      toolAccess: { mode: "inherit" },
      createdAt: 1,
      updatedAt: 1,
    });
  });

  it("expose les outils à demander d'un agent, copiés ; absents, ils n'apparaissent pas (#69)", () => {
    const requestableTools = ["Edit", "Bash"];
    const dto = agentDto(agentFixture({ requestableTools }));
    expect(dto.requestableTools).toEqual(["Edit", "Bash"]);
    expect(dto.requestableTools).not.toBe(requestableTools);
    expect(agentDto(agentFixture({ requestableTools: [] })).requestableTools).toEqual([]);
    expect(agentDto(agentFixture())).not.toHaveProperty("requestableTools");
  });

  it("expose une tâche (résultat, échec, consommation)", () => {
    const failure = { kind: "failed", reason: "max_turns", message: "trop long" } as const;
    expect(taskDto(taskFixture({ status: "review", result: "fait", failure }))).toEqual({
      id: "task-1",
      title: "Écrire",
      description: "",
      status: "review",
      officeId: "office-1",
      agentId: "agent-1",
      groupId: null,
      result: "fait",
      resultTruncated: false,
      failure,
      usage: null,
      feedback: null,
      reviewedResult: null,
      reviewedResultTruncated: false,
      pausedAt: null,
      pendingQuestion: null,
      exchanges: [],
      ceoDecision: null,
      routine: null,
      createdByAgent: null,
      completedAt: null,
      createdAt: 1,
      updatedAt: 1,
    });
  });

  it("expose la trace d'une tâche créée par un agent (#212)", () => {
    const createdByAgent = { agentId: "a", sourceTaskId: "s", depth: 1, requestId: "r" };
    const dto = taskDto(taskFixture({ createdByAgent }));
    expect(dto.createdByAgent).toEqual(createdByAgent);
    expect(dto.createdByAgent).not.toBe(createdByAgent);
  });

  it("transmet le contexte d'organisation dans l'affectation, avec la forme de task.assign (#212)", () => {
    const organisation = {
      offices: [{ officeId: "office-1", name: "Open Space" }],
      team: [{ agentId: "agent-1", name: "Ada", role: "Dev", officeId: "office-1" }],
      sourceDepth: 0,
      remainingTaskCreations: 5,
    };
    const assignment: TaskAssignment = { ...assignmentFixture("t1"), organisation };
    const { tools, ...rest } = assignmentDto(assignment);
    const wire: Omit<AssignCommand, "type"> = rest;
    expect(wire.organisation).toEqual(organisation);
    expect(wire.organisation).not.toBe(organisation);
    expect(tools).toEqual([]);
    expect(assignmentDto(assignmentFixture("t1"))).not.toHaveProperty("organisation");
  });

  it("transmet le catalogue des workflows dans le contexte d'organisation (#213)", () => {
    const workflows = {
      catalog: [
        {
          workflowId: "wf-1",
          name: "Rédiger puis relire",
          description: "",
          stepCount: 2,
          agentIds: ["agent-1"],
          needsRepair: false,
        },
      ],
      truncated: false,
      remainingWorkflowCreations: 2,
      remainingWorkflowStarts: 5,
    };
    const organisation = {
      offices: [{ officeId: "office-1", name: "Open Space" }],
      team: [{ agentId: "agent-1", name: "Ada", role: "Dev", officeId: "office-1" }],
      sourceDepth: 0,
      remainingTaskCreations: 5,
      workflows,
    };
    const assignment: TaskAssignment = { ...assignmentFixture("t1"), organisation };
    const { tools: _tools, ...rest } = assignmentDto(assignment);
    void _tools;
    const wire: Omit<AssignCommand, "type"> = rest;
    expect(wire.organisation?.workflows).toEqual(workflows);
    expect(wire.organisation?.workflows).not.toBe(workflows);
    expect(wire.organisation?.workflows?.catalog[0]?.agentIds).not.toBe(
      workflows.catalog[0]?.agentIds,
    );
  });

  it("expose la trace de l'agent qui a créé un workflow, ou null (#213)", () => {
    const createdByAgent = { agentId: "a", sourceTaskId: "s", requestId: "r" };
    const dto = workflowDto(workflowFixture({ createdByAgent }));
    expect(dto.createdByAgent).toEqual(createdByAgent);
    expect(dto.createdByAgent).not.toBe(createdByAgent);
    expect(workflowDto(workflowFixture()).createdByAgent).toBeNull();
  });

  it("expose la trace de l'agent qui a lancé une exécution, ou null (#213)", () => {
    const startedByAgent = { agentId: "a", sourceTaskId: "s", requestId: "r" };
    const dto = workflowRunDto(workflowRunFixture({ startedByAgent }));
    expect(dto.startedByAgent).toEqual(startedByAgent);
    expect(dto.startedByAgent).not.toBe(startedByAgent);
    expect(workflowRunDto(workflowRunFixture()).startedByAgent).toBeNull();
  });

  it("expose si l'étape courante a démarré sur l'ordinateur (#464)", () => {
    const record = (launchedAt: number | null) => ({
      stepId: "write",
      agentId: "agent-1",
      attemptId: "attempt-1",
      startedAt: 1,
      finishedAt: null,
      issue: "running" as const,
      result: null,
      resultTruncated: false,
      verdict: null,
      failure: null,
      launchedAt,
    });
    const launched = (...history: ReturnType<typeof record>[]) =>
      workflowRunDto(workflowRunFixture({ history })).launched;

    expect(launched()).toBe(false);
    expect(launched(record(null))).toBe(false);
    expect(launched(record(7))).toBe(true);
    expect(launched(record(7), record(null))).toBe(false);
  });

  it("expose qu'une étape a été refusée par l'ordinateur, seulement dans ce cas (#466)", () => {
    const record = {
      stepId: "write",
      agentId: "agent-1",
      attemptId: "attempt-1",
      startedAt: 1,
      finishedAt: 2,
      issue: "failed" as const,
      result: null,
      resultTruncated: false,
      verdict: null,
      failure: "refusé",
      launchedAt: null,
    };
    const run = workflowRunFixture({ history: [record, { ...record, invalidCommand: true }] });
    const [other, refused] = workflowRunDto(run).history;
    expect(other).not.toHaveProperty("invalidCommand");
    expect(refused).toMatchObject({ invalidCommand: true });
  });

  it("expose le lien d'une tâche avec sa routine (#122)", () => {
    const routine = { routineId: "routine-1", dueAt: 7_000, manual: true };
    expect(taskDto(taskFixture({ routine }))).toMatchObject({ routine });
  });

  it("expose la décision du CEO (justification, consigne reformulée, date)", () => {
    const ceoDecision = {
      agentId: "agent-1",
      reason: "Elle connaît le front.",
      reformulatedPrompt: null,
      source: "user" as const,
      decidedAt: 5,
    };
    expect(taskDto(taskFixture({ ceoDecision }))).toMatchObject({ ceoDecision });
  });

  it("expose le résultat relu et sa troncature", () => {
    expect(
      taskDto(taskFixture({ reviewedResult: "avant", reviewedResultTruncated: true })),
    ).toMatchObject({ reviewedResult: "avant", reviewedResultTruncated: true });
  });

  it("expose le retour de relecture et le statut backlog", () => {
    expect(taskDto(taskFixture({ feedback: "Reprends" }))).toMatchObject({ feedback: "Reprends" });
    expect(taskDto(taskFixture({ status: "backlog", agentId: null }))).toMatchObject({
      status: "backlog",
      agentId: null,
    });
  });

  it("expose une entrée de journal", () => {
    expect(activityDto(activityFixture())).toEqual({
      id: "entry-1",
      at: 1,
      kind: "office.opened",
      officeId: null,
      agentId: null,
      taskId: null,
      message: "Bureau ouvert : Open Space",
    });
  });

  it("n'expose pas la tentative d'une tâche (détail interne de la répartition)", () => {
    const dto = taskDto(taskFixture({ attempt: { id: "att", claimedAt: 5 } }));
    expect(dto).not.toHaveProperty("attempt");
  });

  it("expose une affectation avec exactement la forme de task.assign (hors type)", () => {
    const assignment: TaskAssignment = {
      taskId: "t1",
      attemptId: "att",
      agent: {
        id: "a1",
        name: "Ada",
        systemPrompt: "p",
        allowedTools: ["Read"],
        toolApproval: "ask_always",
        model: "",
      },
      workingDirectory: "open-space",
      prompt: "Écrire",
      tools: [],
    };
    const dto = assignmentDto(assignment);
    // La partie « fil » reste exactement celle de task.assign ; `tools` s'y ajoute pour le navigateur.
    const { tools, ...rest } = dto;
    const wire: Omit<AssignCommand, "type"> = rest;
    const back: TaskAssignment = { ...wire, tools };
    expect(back).toEqual(assignment);
    expect(Object.keys(dto).sort()).toEqual(
      ["agent", "attemptId", "prompt", "taskId", "tools", "workingDirectory"].sort(),
    );
  });

  it("transmet les outils à demander dans l'affectation, avec la forme de task.assign (#69)", () => {
    const assignment: TaskAssignment = {
      ...assignmentFixture("t1"),
      agent: { ...assignmentFixture("t1").agent, requestableTools: ["Edit"] },
    };
    const dto = assignmentDto(assignment);
    expect(dto.agent.requestableTools).toEqual(["Edit"]);
    const { tools, ...rest } = dto;
    const wire: Omit<AssignCommand, "type"> = rest;
    expect(wire.agent.requestableTools).toEqual(["Edit"]);
    expect(tools).toEqual([]);
    expect(assignmentDto(assignmentFixture("t1")).agent).not.toHaveProperty("requestableTools");
  });

  it("agentDto : niveaux par skill copiés, absents sans réglage (#209)", () => {
    const skillLevels = { deploy: "auto", lint: "never" } as const;
    const dto = agentDto(agentFixture({ skillLevels }));
    expect(dto.skillLevels).toEqual({ deploy: "auto", lint: "never" });
    expect(dto.skillLevels).not.toBe(skillLevels);
    expect(agentDto(agentFixture())).not.toHaveProperty("skillLevels");
  });

  it("transmet les niveaux par skill dans l'affectation, avec la forme de task.assign (#209)", () => {
    const assignment: TaskAssignment = {
      ...assignmentFixture("t1"),
      agent: { ...assignmentFixture("t1").agent, skillLevels: { deploy: "auto" } },
    };
    const { tools, ...rest } = assignmentDto(assignment);
    const wire: Omit<AssignCommand, "type"> = rest;
    expect(wire.agent.skillLevels).toEqual({ deploy: "auto" });
    expect(tools).toEqual([]);
    expect(assignmentDto(assignmentFixture("t1")).agent).not.toHaveProperty("skillLevels");
  });

  it("expose les outils effectifs de l'affectation (copiés, sans champ inconnu)", () => {
    const docs = toolFixture();
    const tainted = { ...toolFixture({ id: "gh" }), token: "ghp_x" } as never;
    const dto = assignmentDto(assignmentFixture("t1", { tools: [docs, tainted] }));
    expect(dto.tools).toEqual([toolDto(docs), toolDto(toolFixture({ id: "gh" }))]);
    expect(JSON.stringify(dto)).not.toContain("ghp_x");
  });

  it("transmet la sorte d'étape ; absente, elle n'apparaît pas (étape de travail)", () => {
    const assignment: TaskAssignment = { ...assignmentFixture("t1"), stepKind: "check" };
    expect(assignmentDto(assignment).stepKind).toBe("check");
    expect(assignmentDto(assignmentFixture("t1"))).not.toHaveProperty("stepKind");
  });
});
