import { describe, expect, it } from "vitest";
import {
  AGENT_ACTION_REFUSAL_CODES,
  MAX_AGENT_TASK_DESCRIPTION_LENGTH,
  MAX_DELEGATION_DEPTH,
  MAX_TASKS_CREATED_PER_TASK,
  MAX_TASK_TITLE_LENGTH,
  canCreateAgentTasks,
  type AgentTaskCreation,
} from "@open-space/shared/domain";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import {
  buildOrganisationContext,
  createAgentTask,
  remainingTaskCreations,
  taskDepth,
  type AgentTaskContext,
  type AgentTaskRequest,
} from "./agent-task-creation";
import type { Agent } from "./agent";
import type { Office } from "./office";
import type { Task } from "./task";

const SOURCE: Task = taskFixture({
  id: "source",
  status: "in_progress",
  agentId: "agent-1",
  officeId: "office-1",
  attempt: { id: "attempt-1", claimedAt: 5 },
});

const request = (action: Partial<AgentTaskCreation> = {}): AgentTaskRequest => ({
  requestId: "req-1",
  taskId: "source",
  attemptId: "attempt-1",
  agentId: "agent-1",
  action: { kind: "create_task", title: "Relire le texte", ...action },
});

const OFFICES: Office[] = [
  officeFixture(),
  officeFixture({ id: "office-2", name: "Marketing", slot: { x: 1, y: 0 } }),
  officeFixture({ id: "ceo-office", kind: "ceo", name: "Bureau du CEO", slot: { x: 2, y: 0 } }),
];

const BOB = agentFixture({ id: "bob", name: "Bob", officeId: "office-2" });

const context = (override: Partial<AgentTaskContext> = {}): AgentTaskContext => ({
  source: SOURCE,
  createdCount: 0,
  agent: null,
  offices: OFFICES,
  ...override,
});

const create = (req: AgentTaskRequest, ctx: AgentTaskContext = context()) =>
  createAgentTask({ id: "new-1", now: 42 }, req, ctx);

describe("profondeur de délégation", () => {
  it("vaut 0 pour une tâche qui n'a pas été créée par un agent", () => {
    expect(taskDepth(taskFixture())).toBe(0);
  });

  it("est celle de la tâche créée par un agent", () => {
    const createdByAgent = { agentId: "a", sourceTaskId: "s", depth: 1, requestId: "r" };
    expect(taskDepth(taskFixture({ createdByAgent }))).toBe(1);
  });

  it("le budget restant décompte les tâches déjà créées, sans descendre sous 0", () => {
    expect(remainingTaskCreations(0)).toBe(MAX_TASKS_CREATED_PER_TASK);
    expect(remainingTaskCreations(2)).toBe(MAX_TASKS_CREATED_PER_TASK - 2);
    expect(remainingTaskCreations(MAX_TASKS_CREATED_PER_TASK + 3)).toBe(0);
  });
});

describe("createAgentTask : tâche confiée à un agent", () => {
  it("crée une tâche « À faire » dans le bureau de l'agent cible, avec sa trace", () => {
    const result = create(request({ agentId: "bob" }), context({ agent: BOB }));
    expect(result).toMatchObject({
      ok: true,
      value: {
        id: "new-1",
        title: "Relire le texte",
        description: "",
        status: "todo",
        agentId: "bob",
        officeId: "office-2",
        createdAt: 42,
        createdByAgent: {
          agentId: "agent-1",
          sourceTaskId: "source",
          depth: 1,
          requestId: "req-1",
        },
      },
    });
  });

  it("l'agent peut se confier une tâche à lui-même", () => {
    const self = agentFixture({ id: "agent-1" });
    const result = create(request({ agentId: "agent-1" }), context({ agent: self }));
    expect(result).toMatchObject({ ok: true, value: { agentId: "agent-1", status: "todo" } });
  });

  it("accepte un officeId égal au bureau de l'agent, le refuse sinon (invalid_action)", () => {
    expect(
      create(request({ agentId: "bob", officeId: "office-2" }), context({ agent: BOB })).ok,
    ).toBe(true);
    expect(
      create(request({ agentId: "bob", officeId: "office-1" }), context({ agent: BOB })),
    ).toMatchObject({ ok: false, error: { code: "invalid_action" } });
  });

  it("refuse un agent inconnu (unknown_agent)", () => {
    expect(create(request({ agentId: "ghost" }), context({ agent: null }))).toMatchObject({
      ok: false,
      error: { code: "unknown_agent" },
    });
  });

  it("refuse le CEO (unknown_agent)", () => {
    const ceo = agentFixture({ id: "ceo", kind: "ceo", officeId: "ceo-office" });
    expect(create(request({ agentId: "ceo" }), context({ agent: ceo }))).toMatchObject({
      ok: false,
      error: { code: "unknown_agent" },
    });
  });

  it("refuse un agent sans bureau (unknown_agent)", () => {
    const drifter: Agent = agentFixture({ id: "drifter", officeId: null });
    expect(create(request({ agentId: "drifter" }), context({ agent: drifter }))).toMatchObject({
      ok: false,
      error: { code: "unknown_agent" },
    });
  });
});

describe("createAgentTask : tâche au backlog", () => {
  it("sans agent ni bureau : backlog du bureau de la tâche source", () => {
    const result = create(request());
    expect(result).toMatchObject({
      ok: true,
      value: { status: "backlog", agentId: null, officeId: "office-1" },
    });
  });

  it("avec un officeId : backlog de ce bureau", () => {
    expect(create(request({ officeId: "office-2" }))).toMatchObject({
      ok: true,
      value: { status: "backlog", officeId: "office-2" },
    });
  });

  it("refuse un bureau inconnu et le bureau du CEO (unknown_office)", () => {
    expect(create(request({ officeId: "ghost" }))).toMatchObject({
      ok: false,
      error: { code: "unknown_office" },
    });
    expect(create(request({ officeId: "ceo-office" }))).toMatchObject({
      ok: false,
      error: { code: "unknown_office" },
    });
  });
});

describe("createAgentTask : texte de la tâche", () => {
  it("rogne le titre et garde la description", () => {
    expect(create(request({ title: "  Relire  ", description: "Le texte." }))).toMatchObject({
      ok: true,
      value: { title: "Relire", description: "Le texte." },
    });
  });

  it("refuse un titre vide, trop long ou sur plusieurs lignes (invalid_action)", () => {
    for (const title of [" ", "x".repeat(MAX_TASK_TITLE_LENGTH + 1), "a\nb"]) {
      expect(create(request({ title }))).toMatchObject({
        ok: false,
        error: { code: "invalid_action" },
      });
    }
    expect(create(request({ title: "x".repeat(MAX_TASK_TITLE_LENGTH) })).ok).toBe(true);
  });

  it("refuse une description trop longue, sans la tronquer (invalid_action)", () => {
    const long = "d".repeat(MAX_AGENT_TASK_DESCRIPTION_LENGTH + 1);
    expect(create(request({ description: long }))).toMatchObject({
      ok: false,
      error: { code: "invalid_action" },
    });
    expect(create(request({ description: long.slice(1) })).ok).toBe(true);
  });
});

describe("createAgentTask : caractères de contrôle et de direction", () => {
  it.each([
    ["inversion de sens U+202E", "Relire\u202Efdp.exe"],
    ["caractère de contrôle", "Relire\u0007"],
    ["espace de largeur nulle", "Re\u200Blire"],
    ["contrôle C1", "Relire\u0085suite"],
    ["tabulation", "Relire\tvite"],
  ])("refuse dans le titre : %s (invalid_action)", (_label, title) => {
    expect(create(request({ title }))).toMatchObject({
      ok: false,
      error: { code: "invalid_action" },
    });
  });

  it.each([
    ["inversion de sens U+202E", "Texte\u202Einversé"],
    ["retour chariot", "a\rb"],
    ["tabulation", "a\tb"],
    ["isolat bidirectionnel", "a\u2066b"],
  ])("refuse dans la description : %s (invalid_action)", (_label, description) => {
    expect(create(request({ description }))).toMatchObject({
      ok: false,
      error: { code: "invalid_action" },
    });
  });

  it("accepte les sauts de ligne `\\n` de la description", () => {
    expect(create(request({ description: "a\nb" })).ok).toBe(true);
  });
});

describe("createAgentTask : tâche source", () => {
  it.each([
    ["pas en cours", { ...SOURCE, status: "todo" as const }],
    ["d'une autre tentative", { ...SOURCE, attempt: { id: "other", claimedAt: 5 } }],
    ["sans tentative", { ...SOURCE, attempt: null }],
    ["d'un autre agent", { ...SOURCE, agentId: "someone" }],
  ])("refuse une tâche source %s (source_inactive)", (_label, source) => {
    expect(create(request(), context({ source }))).toMatchObject({
      ok: false,
      error: { code: "source_inactive" },
    });
  });

  it("une source introuvable (autre entreprise) rend « unavailable », non définitif", () => {
    expect(create(request(), context({ source: null }))).toMatchObject({
      ok: false,
      error: { code: "unavailable" },
    });
  });

  it("la profondeur de la tâche créée est celle de la source + 1", () => {
    const source = {
      ...SOURCE,
      createdByAgent: { agentId: "a", sourceTaskId: "s", depth: 1, requestId: "r0" },
    };
    expect(create(request(), context({ source }))).toMatchObject({
      ok: true,
      value: { createdByAgent: { depth: 2 } },
    });
  });

  it("refuse à la profondeur maximale (depth_exceeded)", () => {
    const source = {
      ...SOURCE,
      createdByAgent: {
        agentId: "a",
        sourceTaskId: "s",
        depth: MAX_DELEGATION_DEPTH,
        requestId: "r0",
      },
    };
    expect(create(request(), context({ source }))).toMatchObject({
      ok: false,
      error: { code: "depth_exceeded" },
    });
  });

  it("refuse la création de trop (budget_exhausted), accepte la dernière", () => {
    expect(create(request(), context({ createdCount: MAX_TASKS_CREATED_PER_TASK - 1 })).ok).toBe(
      true,
    );
    expect(create(request(), context({ createdCount: MAX_TASKS_CREATED_PER_TASK }))).toMatchObject({
      ok: false,
      error: { code: "budget_exhausted" },
    });
  });

  it("tout refus porte un code connu et un message français non vide", () => {
    const refused = create(request(), context({ source: null }));
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(AGENT_ACTION_REFUSAL_CODES).toContain(refused.error.code);
      expect(refused.error.message.length).toBeGreaterThan(0);
    }
  });
});

describe("buildOrganisationContext : contexte transmis à la session", () => {
  const agents = [
    agentFixture({ id: "agent-1", name: "Ada", role: "Dev", officeId: "office-1" }),
    BOB,
    agentFixture({ id: "ceo", kind: "ceo", name: "CEO", officeId: "ceo-office" }),
    agentFixture({ id: "drifter", name: "Zoé", officeId: null }),
  ];

  it("liste l'équipe sans le CEO ni les agents sans bureau, et les bureaux sans celui du CEO", () => {
    const context = buildOrganisationContext(SOURCE, 0, agents, OFFICES);
    expect(context).toEqual({
      offices: [
        { officeId: "office-1", name: "Open Space" },
        { officeId: "office-2", name: "Marketing" },
      ],
      team: [
        { agentId: "agent-1", name: "Ada", role: "Dev", officeId: "office-1" },
        { agentId: "bob", name: "Bob", role: "Développeuse", officeId: "office-2" },
      ],
      sourceDepth: 0,
      remainingTaskCreations: MAX_TASKS_CREATED_PER_TASK,
    });
  });

  it("porte la profondeur de la tâche et le budget restant", () => {
    const source = {
      ...SOURCE,
      createdByAgent: { agentId: "a", sourceTaskId: "s", depth: 1, requestId: "r" },
    };
    const context = buildOrganisationContext(source, 2, agents, OFFICES);
    expect(context).toMatchObject({
      sourceDepth: 1,
      remainingTaskCreations: MAX_TASKS_CREATED_PER_TASK - 2,
    });
    expect(
      canCreateAgentTasks(context?.sourceDepth ?? -1, context?.remainingTaskCreations ?? 0),
    ).toBe(true);
  });

  it("n'en rend aucun à la profondeur maximale ni budget épuisé", () => {
    const deep = {
      ...SOURCE,
      createdByAgent: {
        agentId: "a",
        sourceTaskId: "s",
        depth: MAX_DELEGATION_DEPTH,
        requestId: "r",
      },
    };
    expect(buildOrganisationContext(deep, 0, agents, OFFICES)).toBeNull();
    expect(
      buildOrganisationContext(SOURCE, MAX_TASKS_CREATED_PER_TASK, agents, OFFICES),
    ).toBeNull();
  });

  it("borne les textes et la taille aux limites du protocole", () => {
    const many = Array.from({ length: 130 }, (_, i) =>
      agentFixture({ id: `m${i}`, name: "n".repeat(300), role: "", officeId: "office-1" }),
    );
    const context = buildOrganisationContext(SOURCE, 0, many, OFFICES);
    expect(context?.team).toHaveLength(100);
    expect(context?.team[0]?.name).toHaveLength(255);
  });
});

describe("createAgentTask : avec un workflow (#213)", () => {
  it("crée la tâche au backlog du bureau de la tâche source : le workflow décidera de l'agent", () => {
    const result = create(request({ workflowId: "wf-1" }));
    expect(result).toMatchObject({
      ok: true,
      value: {
        status: "backlog",
        agentId: null,
        officeId: "office-1",
        createdByAgent: { agentId: "agent-1", sourceTaskId: "source", depth: 1 },
      },
    });
  });

  it("refuse un agent ou un bureau en plus du workflow (invalid_action)", () => {
    for (const extra of [{ agentId: "bob" }, { officeId: "office-2" }]) {
      const result = create(request({ workflowId: "wf-1", ...extra }), context({ agent: BOB }));
      expect(result).toMatchObject({ ok: false, error: { code: "invalid_action" } });
      expect(!result.ok && result.error.message).toContain("workflow");
    }
  });
});
