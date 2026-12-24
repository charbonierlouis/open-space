import { describe, expect, it } from "vitest";
import {
  MAX_DELEGATION_DEPTH,
  MAX_ORGANISATION_FIELD_LENGTH,
  MAX_ORGANISATION_WORKFLOWS,
  MAX_WORKFLOWS_CREATED_PER_TASK,
  MAX_WORKFLOW_STARTS_PER_TASK,
  isAgentWorkflowBudget,
  type AgentWorkflowCreation,
} from "@open-space/shared/domain";
import {
  agentFixture,
  agentGroupFixture,
  taskFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import {
  buildWorkflowContext,
  checkAgentWorkflowStart,
  checkLaunchableTarget,
  checkWorkflowLaunchable,
  checkWorkflowStartBudget,
  createAgentWorkflow,
  refusalOfStartError,
  remainingWorkflowCreations,
  remainingWorkflowStarts,
  type AgentWorkflowCreationRequest,
  type AgentWorkflowStartRequest,
} from "./agent-workflow-actions";
import { DEFAULT_WORKFLOWS } from "./default-workflows";
import type { Task } from "./task";

const SOURCE: Task = taskFixture({
  id: "source",
  status: "in_progress",
  agentId: "agent-1",
  attempt: { id: "attempt-1", claimedAt: 5 },
});

const ADA = agentFixture();
const BOB = agentFixture({ id: "bob", name: "Bob", officeId: "office-2" });
const CEO = agentFixture({ id: "ceo", kind: "ceo", name: "CEO", officeId: "ceo-office" });
const AGENTS = [ADA, BOB, CEO];

const draft = (override: Partial<AgentWorkflowCreation> = {}): AgentWorkflowCreation => ({
  kind: "create_workflow",
  name: "Rédiger puis relire",
  description: "Un texte, une relecture.",
  startStepId: "write",
  maxLoops: 3,
  steps: [
    {
      id: "write",
      type: "work",
      title: "Rédiger",
      instructions: "Rédige le texte.",
      agentId: "bob",
      next: { kind: "step", stepId: "review" },
    },
    {
      id: "review",
      type: "check",
      title: "Relire",
      instructions: "Relis le texte.\nSois précis.",
      agentId: "agent-1",
      onOk: { kind: "end" },
      onKo: { kind: "step", stepId: "write" },
    },
  ],
  ...override,
});

const creationRequest = (
  action: AgentWorkflowCreation = draft(),
  override: Partial<AgentWorkflowCreationRequest> = {},
): AgentWorkflowCreationRequest => ({
  requestId: "req-1",
  taskId: "source",
  attemptId: "attempt-1",
  agentId: "agent-1",
  action,
  ...override,
});

const create = (
  request: AgentWorkflowCreationRequest = creationRequest(),
  context: Partial<{ source: Task | null; createdCount: number; agents: typeof AGENTS }> = {},
) =>
  createAgentWorkflow({ id: "wf-new", now: 42 }, request, {
    source: SOURCE,
    createdCount: 0,
    agents: AGENTS,
    ...context,
  });

const refused = (result: ReturnType<typeof create>) => {
  if (result.ok) throw new Error("refus attendu");
  return result.error;
};

describe("budgets de workflows", () => {
  it("décompte les créations et lancements déjà faits, sans descendre sous 0", () => {
    expect(remainingWorkflowCreations(0)).toBe(MAX_WORKFLOWS_CREATED_PER_TASK);
    expect(remainingWorkflowCreations(1)).toBe(MAX_WORKFLOWS_CREATED_PER_TASK - 1);
    expect(remainingWorkflowCreations(MAX_WORKFLOWS_CREATED_PER_TASK + 4)).toBe(0);
    expect(remainingWorkflowStarts(0)).toBe(MAX_WORKFLOW_STARTS_PER_TASK);
    expect(remainingWorkflowStarts(MAX_WORKFLOW_STARTS_PER_TASK + 4)).toBe(0);
  });

  it("un budget restant est toujours valide pour le protocole", () => {
    for (const created of [0, 1, 2, 9]) {
      for (const started of [0, 3, 5, 12]) {
        expect(
          isAgentWorkflowBudget(
            remainingWorkflowCreations(created),
            remainingWorkflowStarts(started),
          ),
        ).toBe(true);
      }
    }
  });
});

describe("createAgentWorkflow : création d'un workflow par un agent", () => {
  it("crée un workflow de l'entreprise avec la trace de l'agent, l'étape de contrôle comprise", () => {
    const result = create();
    expect(result).toMatchObject({
      ok: true,
      value: {
        id: "wf-new",
        origin: "custom",
        name: "Rédiger puis relire",
        description: "Un texte, une relecture.",
        startStepId: "write",
        maxLoops: 3,
        createdAt: 42,
        updatedAt: 42,
        createdByAgent: { agentId: "agent-1", sourceTaskId: "source", requestId: "req-1" },
      },
    });
    expect(result.ok && result.value.steps.map((step) => step.type)).toEqual(["work", "check"]);
  });

  it("garde les retours à la ligne des consignes et de la description", () => {
    const result = create(creationRequest(draft({ description: "Ligne 1\nLigne 2" })));
    expect(result).toMatchObject({ ok: true, value: { description: "Ligne 1\nLigne 2" } });
    expect(result.ok && result.value.steps[1]?.instructions).toBe("Relis le texte.\nSois précis.");
  });

  it("refuse une boucle sans contrôle avec le champ et le message du domaine", () => {
    const loop = draft({
      steps: [
        {
          id: "a",
          type: "work",
          title: "A",
          instructions: "a",
          agentId: "bob",
          next: { kind: "step", stepId: "b" },
        },
        {
          id: "b",
          type: "work",
          title: "B",
          instructions: "b",
          agentId: "bob",
          next: { kind: "step", stepId: "a" },
        },
      ],
      startStepId: "a",
    });
    expect(refused(create(creationRequest(loop)))).toEqual({
      code: "invalid_action",
      message:
        "« steps.0 » : L'étape « A » fait partie d'une boucle sans contrôle : ajoutez une étape de contrôle dans la boucle.",
    });
  });

  it("refuse une limite de tours hors de 1 à 10", () => {
    for (const maxLoops of [0, 11, 2.5]) {
      const error = refused(create(creationRequest(draft({ maxLoops }))));
      expect(error.code).toBe("invalid_action");
      expect(error.message).toMatch(/^« maxLoops » : /);
    }
  });

  it("refuse plus de 20 étapes", () => {
    const steps = Array.from({ length: 21 }, (_, n) => ({
      id: `s${n}`,
      type: "work" as const,
      title: `Étape ${n}`,
      instructions: "Fais.",
      agentId: "bob",
      next: n === 20 ? { kind: "end" as const } : { kind: "step" as const, stepId: `s${n + 1}` },
    }));
    const error = refused(create(creationRequest(draft({ steps, startStepId: "s0" }))));
    expect(error).toEqual({
      code: "invalid_action",
      message: "« steps » : Un workflow contient au plus 20 étapes.",
    });
  });

  it("refuse une étape dont l'agent est le CEO, renvoyé ou inconnu", () => {
    for (const agentId of ["ceo", "disparu"]) {
      const steps = draft().steps.map((step, index) => (index === 0 ? { ...step, agentId } : step));
      const error = refused(create(creationRequest(draft({ steps }))));
      expect(error.code).toBe("invalid_action");
      expect(error.message).toMatch(/^« steps\.0\.agentId » : /);
    }
  });

  it("refuse l'agent d'une étape qui n'a pas de bureau", () => {
    const homeless = agentFixture({ id: "bob", name: "Bob", officeId: null });
    const error = refused(create(creationRequest(), { agents: [ADA, homeless, CEO] }));
    expect(error).toEqual({
      code: "invalid_action",
      message:
        "« steps.0.agentId » : Cet agent n'a pas de bureau : placez-le dans un bureau d'abord.",
    });
  });

  it("refuse un caractère de contrôle dans le nom, le titre d'une étape ou les consignes", () => {
    const withStep = (patch: Record<string, string>) =>
      draft({
        steps: draft().steps.map((step, index) => (index === 0 ? { ...step, ...patch } : step)),
      });
    const cases: [AgentWorkflowCreation, string][] = [
      [draft({ name: "Nom\ninjecté" }), "name"],
      [draft({ name: "Nom\u202etxet" }), "name"],
      [withStep({ title: "Titre\u0000" }), "steps.0.title"],
      [withStep({ title: "Titre\r\nsuite" }), "steps.0.title"],
      [withStep({ instructions: "Fais\u0007" }), "steps.0.instructions"],
      [draft({ description: "a\u200bb" }), "description"],
    ];
    for (const [action, field] of cases) {
      const error = refused(create(creationRequest(action)));
      expect(error.code).toBe("invalid_action");
      expect(error.message).toMatch(new RegExp(`^« ${field.replace(".", "\\.")} » : `));
    }
  });

  it("source introuvable : unavailable (une autre entreprise a pu relayer la demande)", () => {
    expect(refused(create(creationRequest(), { source: null })).code).toBe("unavailable");
  });

  it("source plus en cours, autre tentative ou autre agent : source_inactive", () => {
    const sources: Task[] = [
      { ...SOURCE, status: "review", attempt: null },
      { ...SOURCE, attempt: { id: "autre", claimedAt: 5 } },
      { ...SOURCE, agentId: "bob" },
    ];
    for (const source of sources) {
      expect(refused(create(creationRequest(), { source })).code).toBe("source_inactive");
    }
  });

  it("source à la profondeur maximale : depth_exceeded", () => {
    const deep: Task = {
      ...SOURCE,
      createdByAgent: {
        agentId: "x",
        sourceTaskId: "y",
        depth: MAX_DELEGATION_DEPTH,
        requestId: "r",
      },
    };
    expect(refused(create(creationRequest(), { source: deep })).code).toBe("depth_exceeded");
  });

  it("refuse le workflow au-delà du budget par tâche source : budget_exhausted", () => {
    expect(create(creationRequest(), { createdCount: MAX_WORKFLOWS_CREATED_PER_TASK - 1 }).ok).toBe(
      true,
    );
    const error = refused(
      create(creationRequest(), { createdCount: MAX_WORKFLOWS_CREATED_PER_TASK }),
    );
    expect(error.code).toBe("budget_exhausted");
    expect(error.message).toContain("workflows");
  });
});

describe("checkWorkflowStartBudget", () => {
  it("refuse au-delà du budget de lancements, en le disant", () => {
    expect(checkWorkflowStartBudget(MAX_WORKFLOW_STARTS_PER_TASK - 1)).toBeNull();
    const refusal = checkWorkflowStartBudget(MAX_WORKFLOW_STARTS_PER_TASK);
    expect(refusal?.code).toBe("budget_exhausted");
    expect(refusal?.message).toContain("lancés");
  });
});

describe("checkLaunchableTarget : tâche lançable par l'agent", () => {
  const TARGET = taskFixture({
    id: "target",
    status: "backlog",
    agentId: null,
    createdByAgent: { agentId: "agent-1", sourceTaskId: "source", depth: 1, requestId: "r" },
  });

  it("accepte une tâche du backlog ou à faire, créée depuis la même source, sans workflow en cours", () => {
    expect(checkLaunchableTarget(SOURCE, TARGET, false)).toBeNull();
    expect(checkLaunchableTarget(SOURCE, { ...TARGET, status: "todo" }, false)).toBeNull();
  });

  it("refuse une cible absente, la tâche source elle-même, ou celle d'une autre source", () => {
    expect(checkLaunchableTarget(SOURCE, null, false)?.code).toBe("task_not_launchable");
    expect(checkLaunchableTarget(SOURCE, { ...SOURCE, status: "todo" }, false)?.code).toBe(
      "task_not_launchable",
    );
    const other = {
      ...TARGET,
      createdByAgent: { agentId: "agent-1", sourceTaskId: "autre", depth: 1, requestId: "r" },
    };
    expect(checkLaunchableTarget(SOURCE, other, false)?.code).toBe("task_not_launchable");
  });

  it("refuse une tâche créée par l'utilisateur (sans trace d'agent)", () => {
    expect(checkLaunchableTarget(SOURCE, { ...TARGET, createdByAgent: null }, false)?.code).toBe(
      "task_not_launchable",
    );
  });

  it("refuse une tâche qui n'est ni au backlog ni à faire, ou qui a un workflow en cours", () => {
    for (const status of ["in_progress", "review", "done"] as const) {
      expect(checkLaunchableTarget(SOURCE, { ...TARGET, status }, false)?.code).toBe(
        "task_not_launchable",
      );
    }
    expect(checkLaunchableTarget(SOURCE, TARGET, true)?.code).toBe("task_not_launchable");
  });
});

describe("checkWorkflowLaunchable : workflow lançable", () => {
  it("accepte un workflow de l'entreprise dont chaque étape a un agent embauché avec bureau", () => {
    const workflow = workflowFixture({
      steps: workflowFixture().steps.map((step) => ({ ...step, agentId: "agent-1" })),
    });
    expect(checkWorkflowLaunchable(workflow, AGENTS)).toBeNull();
  });

  it("workflow absent : unknown_workflow", () => {
    expect(checkWorkflowLaunchable(null, AGENTS)?.code).toBe("unknown_workflow");
  });

  it("workflow par défaut : workflow_not_launchable", () => {
    const [builtin] = DEFAULT_WORKFLOWS;
    expect(checkWorkflowLaunchable(builtin ?? null, AGENTS)?.code).toBe("workflow_not_launchable");
  });

  it("agent d'étape renvoyé, à choisir ou sans bureau : workflow_not_launchable", () => {
    const base = workflowFixture();
    const fired = workflowFixture({
      steps: base.steps.map((step) => ({ ...step, agentId: "disparu" })),
    });
    const unset = workflowFixture({
      steps: base.steps.map((step) => ({ ...step, agentId: null })),
    });
    const homeless = [agentFixture({ officeId: null }), BOB, CEO];
    expect(checkWorkflowLaunchable(fired, AGENTS)?.code).toBe("workflow_not_launchable");
    expect(checkWorkflowLaunchable(unset, AGENTS)?.code).toBe("workflow_not_launchable");
    expect(checkWorkflowLaunchable(base, homeless)?.code).toBe("workflow_not_launchable");
  });
});

describe("checkAgentWorkflowStart : lancer un workflow sur une tâche", () => {
  const request = (
    override: Partial<AgentWorkflowStartRequest> = {},
  ): AgentWorkflowStartRequest => ({
    requestId: "req-2",
    taskId: "source",
    attemptId: "attempt-1",
    agentId: "agent-1",
    action: { kind: "start_workflow", workflowId: "workflow-1", taskId: "target" },
    ...override,
  });
  const WORKFLOW = workflowFixture();
  const TARGET = taskFixture({
    id: "target",
    status: "todo",
    createdByAgent: { agentId: "agent-1", sourceTaskId: "source", depth: 1, requestId: "r" },
  });
  const context = (
    override: Partial<Parameters<typeof checkAgentWorkflowStart>[1]> = {},
  ): Parameters<typeof checkAgentWorkflowStart>[1] => ({
    source: SOURCE,
    startedCount: 0,
    target: TARGET,
    targetRunActive: false,
    workflow: WORKFLOW,
    agents: AGENTS,
    ...override,
  });

  it("accepte le lancement quand tout est réuni", () => {
    expect(checkAgentWorkflowStart(request(), context())).toBeNull();
  });

  it("vérifie d'abord la source : introuvable, inactive, profondeur, puis le budget", () => {
    expect(checkAgentWorkflowStart(request(), context({ source: null }))?.code).toBe("unavailable");
    expect(
      checkAgentWorkflowStart(request(), context({ source: { ...SOURCE, status: "review" } }))
        ?.code,
    ).toBe("source_inactive");
    expect(
      checkAgentWorkflowStart(request(), context({ startedCount: MAX_WORKFLOW_STARTS_PER_TASK }))
        ?.code,
    ).toBe("budget_exhausted");
  });

  it("refuse la cible puis le workflow", () => {
    expect(checkAgentWorkflowStart(request(), context({ target: null }))?.code).toBe(
      "task_not_launchable",
    );
    expect(checkAgentWorkflowStart(request(), context({ workflow: null }))?.code).toBe(
      "unknown_workflow",
    );
  });
});

describe("refusalOfStartError : erreur de StartWorkflowRun → refus du protocole", () => {
  it("workflow introuvable, agent d'étape ou conflit de tâche", () => {
    expect(
      refusalOfStartError({ code: "unknown_reference", field: "workflowId", message: "m" }).code,
    ).toBe("unknown_workflow");
    expect(
      refusalOfStartError({ code: "invalid", field: "steps.1.agentId", message: "m" }).code,
    ).toBe("workflow_not_launchable");
    expect(refusalOfStartError({ code: "workflow_not_launchable", message: "m" }).code).toBe(
      "workflow_not_launchable",
    );
    for (const code of [
      "workflow_run_active",
      "invalid_transition",
      "task_in_progress",
      "task_claimed",
    ] as const) {
      expect(refusalOfStartError({ code, message: "m" }).code).toBe("task_not_launchable");
    }
    expect(refusalOfStartError({ code: "not_found", message: "m" }).code).toBe(
      "task_not_launchable",
    );
  });

  it("garde le message du domaine, préfixé du champ quand il en a un", () => {
    expect(
      refusalOfStartError({ code: "invalid", field: "steps.1.agentId", message: "Agent renvoyé." }),
    ).toEqual({ code: "workflow_not_launchable", message: "« steps.1.agentId » : Agent renvoyé." });
    expect(
      refusalOfStartError({ code: "workflow_run_active", message: "Déjà un workflow." }),
    ).toEqual({
      code: "task_not_launchable",
      message: "Déjà un workflow.",
    });
  });
});

describe("buildWorkflowContext : catalogue transmis à la session", () => {
  const team = [{ agentId: "agent-1" }, { agentId: "bob" }];
  const build = (
    workflows = [workflowFixture()],
    counts = { created: 0, started: 0 },
    agents = AGENTS,
  ) => buildWorkflowContext(workflows, agents, team, counts);

  it("décrit un workflow de l'entreprise : nom, description, étapes, agents distincts", () => {
    const workflow = workflowFixture({
      steps: workflowFixture().steps.map((step, index) => ({
        ...step,
        agentId: index === 0 ? "bob" : "agent-1",
      })),
    });
    expect(build([workflow])).toEqual({
      catalog: [
        {
          workflowId: "workflow-1",
          name: "Mon workflow",
          description: "Écrire puis relire.",
          stepCount: 3,
          agentIds: ["bob", "agent-1"],
          needsRepair: false,
        },
      ],
      truncated: false,
      remainingWorkflowCreations: MAX_WORKFLOWS_CREATED_PER_TASK,
      remainingWorkflowStarts: MAX_WORKFLOW_STARTS_PER_TASK,
    });
  });

  it("n'inclut jamais les workflows par défaut", () => {
    expect(build([...DEFAULT_WORKFLOWS]).catalog).toEqual([]);
  });

  it("marque « à réparer » un workflow dont un agent a été renvoyé, sans le lister dans agentIds", () => {
    const workflow = workflowFixture({
      steps: workflowFixture().steps.map((step, index) => ({
        ...step,
        agentId: index === 0 ? "disparu" : "agent-1",
      })),
    });
    const [entry] = build([workflow]).catalog;
    expect(entry).toMatchObject({ needsRepair: true, agentIds: ["agent-1"] });
  });

  it("marque « à réparer » un agent à choisir ou sans bureau", () => {
    const unset = workflowFixture({
      steps: workflowFixture().steps.map((step) => ({ ...step, agentId: null })),
    });
    expect(build([unset]).catalog[0]).toMatchObject({ needsRepair: true, agentIds: [] });
    const homeless = [agentFixture({ officeId: null }), BOB, CEO];
    expect(build([workflowFixture()], undefined, homeless).catalog[0]?.needsRepair).toBe(true);
  });

  it("ne liste dans agentIds que des membres de l'équipe transmise", () => {
    const workflow = workflowFixture({
      steps: workflowFixture().steps.map((step) => ({ ...step, agentId: "carl" })),
    });
    const carl = agentFixture({ id: "carl", name: "Carl" });
    const [entry] = build([workflow], undefined, [...AGENTS, carl]).catalog;
    expect(entry?.agentIds).toEqual([]);
    expect(entry?.needsRepair).toBe(false);
  });

  // Contrat du protocole : le bridge refuse tout `task.assign` dont un workflow dépasse `stepCount` (#459).
  it("annonce au plus un agent par étape, distincts, même quand les groupes en ont davantage", () => {
    const names = ["a", "b", "c", "d", "e"];
    const agents = names.map((id) => agentFixture({ id, name: id }));
    const groups = [
      agentGroupFixture({ id: "devs", memberIds: ["a", "b", "c"] }),
      agentGroupFixture({ id: "relecteurs", memberIds: ["a", "d", "e"] }),
    ];
    const workflow = workflowFixture({
      steps: workflowFixture().steps.map((step, index) => ({
        ...step,
        agentId: null,
        groupId: index === 1 ? "relecteurs" : "devs",
      })),
    });
    const [entry] = buildWorkflowContext(
      [workflow],
      agents,
      names.map((agentId) => ({ agentId })),
      { created: 0, started: 0 },
      groups,
    ).catalog;
    // Le premier membre pas encore cité représente chaque étape.
    expect(entry).toMatchObject({ stepCount: 3, agentIds: ["a", "d", "b"], needsRepair: false });
  });

  it("les plus récemment modifiés d'abord, tronqué à MAX_ORGANISATION_WORKFLOWS", () => {
    const many = Array.from({ length: MAX_ORGANISATION_WORKFLOWS + 3 }, (_, n) =>
      workflowFixture({ id: `w${n}`, name: `W${n}`, updatedAt: n + 1 }),
    );
    const context = build(many);
    expect(context.catalog).toHaveLength(MAX_ORGANISATION_WORKFLOWS);
    expect(context.truncated).toBe(true);
    expect(context.catalog[0]?.workflowId).toBe(`w${MAX_ORGANISATION_WORKFLOWS + 2}`);
    expect(new Set(context.catalog.map((entry) => entry.workflowId)).size).toBe(
      MAX_ORGANISATION_WORKFLOWS,
    );
    expect(build(many.slice(0, MAX_ORGANISATION_WORKFLOWS)).truncated).toBe(false);
  });

  it("borne le nom aux limites du protocole", () => {
    const long = workflowFixture({ name: "x".repeat(MAX_ORGANISATION_FIELD_LENGTH + 20) });
    expect(build([long]).catalog[0]?.name).toHaveLength(MAX_ORGANISATION_FIELD_LENGTH);
  });

  it("transmet les budgets restants, jamais négatifs", () => {
    const context = build([], { created: 1, started: 7 });
    expect(context).toMatchObject({ remainingWorkflowCreations: 1, remainingWorkflowStarts: 0 });
  });
});
