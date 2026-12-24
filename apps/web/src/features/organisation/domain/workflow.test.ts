import { describe, expect, it } from "vitest";
import { workflowFixture } from "../../../testing/organisation-fixtures";
import { agentFixture } from "../../../testing/organisation-fixtures";
import * as shared from "@open-space/shared/domain";
import { DEFAULT_WORKFLOWS } from "./default-workflows";
import {
  DEFAULT_MAX_LOOPS,
  MAX_MAX_LOOPS,
  MIN_MAX_LOOPS,
  MAX_STEP_INSTRUCTIONS_LENGTH,
  MAX_STEP_TITLE_LENGTH,
  MAX_WORKFLOW_DESCRIPTION_LENGTH,
  MAX_WORKFLOW_STEPS,
  createWorkflow,
  duplicateWorkflow,
  ensureWorkflowDeletable,
  stepsToRepair,
  workflowAgentChecker,
  reviseWorkflow,
  type WorkflowDraft,
  type WorkflowStep,
} from "./workflow";

const creation = { id: "w1", now: 5 };
const isAgent = (agentId: string) => ["agent-1", "agent-2"].includes(agentId);

const draftOf = ({ name, description, steps, startStepId, maxLoops }: WorkflowDraft) => ({
  name,
  description,
  steps,
  startStepId,
  maxLoops,
});
const valid = draftOf(workflowFixture());

const step = (id: string, next: string | null, over: Partial<WorkflowStep> = {}): WorkflowStep =>
  ({
    id,
    type: "work",
    title: `Étape ${id}`,
    instructions: "Fais le travail.",
    agentId: "agent-1",
    next: next === null ? { kind: "end" } : { kind: "step", stepId: next },
    ...over,
  }) as WorkflowStep;

const create = (change: Partial<WorkflowDraft>) =>
  createWorkflow(creation, { ...valid, ...change }, isAgent);

describe("createWorkflow : un workflow cohérent", () => {
  it("crée un workflow personnel avec identifiant et dates, textes rognés", () => {
    const result = create({ name: "  Mon workflow  ", description: "  Utile.  " });
    expect(result).toMatchObject({
      ok: true,
      value: {
        id: "w1",
        origin: "custom",
        name: "Mon workflow",
        description: "Utile.",
        startStepId: "write",
        maxLoops: 3,
        createdAt: 5,
        updatedAt: 5,
      },
    });
  });

  it("accepte une boucle qui passe par un contrôle (corriger puis relire)", () => {
    expect(create({}).ok).toBe(true);
  });

  it("accepte un workflow d'une seule étape qui termine", () => {
    const result = create({ steps: [step("a", null)], startStepId: "a" });
    expect(result.ok).toBe(true);
  });

  it("accepte un contrôle dont les deux suites terminent", () => {
    const check = step("a", null, { type: "check", onOk: { kind: "end" }, onKo: { kind: "end" } });
    expect(create({ steps: [check], startStepId: "a" }).ok).toBe(true);
  });

  it("accepte les bornes : 1 et 10 tours, 20 étapes", () => {
    expect(create({ maxLoops: 1 }).ok).toBe(true);
    expect(create({ maxLoops: 10 }).ok).toBe(true);
    const chain = Array.from({ length: MAX_WORKFLOW_STEPS }, (_, i) =>
      step(`s${i}`, i === MAX_WORKFLOW_STEPS - 1 ? null : `s${i + 1}`),
    );
    expect(create({ steps: chain, startStepId: "s0" }).ok).toBe(true);
  });
});

describe("createWorkflow : refus avec un message clair", () => {
  const refused = (change: Partial<WorkflowDraft>, field: string, message?: RegExp) => {
    const result = create(change);
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field } });
    if (message && !result.ok) expect(result.error.message).toMatch(message);
  };

  it("nom vide ou trop long", () => {
    refused({ name: "  " }, "name");
    refused({ name: "x".repeat(81) }, "name");
  });

  it("description trop longue", () => {
    refused({ description: "x".repeat(MAX_WORKFLOW_DESCRIPTION_LENGTH + 1) }, "description");
  });

  it("aucune étape", () => {
    refused({ steps: [], startStepId: "write" }, "steps", /au moins une étape/i);
  });

  it("trop d'étapes", () => {
    const many = Array.from({ length: MAX_WORKFLOW_STEPS + 1 }, (_, i) =>
      step(`s${i}`, i === MAX_WORKFLOW_STEPS ? null : `s${i + 1}`),
    );
    refused({ steps: many, startStepId: "s0" }, "steps", /20 étapes/);
  });

  it("étape de départ non définie", () => {
    refused({ startStepId: "" }, "startStepId", /départ/i);
  });

  it("étape de départ inexistante", () => {
    refused({ startStepId: "fantome" }, "startStepId", /départ/i);
  });

  it("suite inexistante (étape de travail)", () => {
    const steps = [step("a", "fantome")];
    refused({ steps, startStepId: "a" }, "steps.0.next", /« Étape a ».*n'existe pas/);
  });

  it("suite inexistante (contrôle, si ce n'est pas bon)", () => {
    const check = step("a", null, {
      type: "check",
      onOk: { kind: "end" },
      onKo: { kind: "step", stepId: "fantome" },
    });
    refused({ steps: [check], startStepId: "a" }, "steps.0.onKo", /n'existe pas/);
  });

  it("suite inexistante (contrôle, si c'est bon)", () => {
    const check = step("a", null, {
      type: "check",
      onOk: { kind: "step", stepId: "fantome" },
      onKo: { kind: "end" },
    });
    refused({ steps: [check], startStepId: "a" }, "steps.0.onOk", /n'existe pas/);
  });

  it("étape inaccessible depuis le départ", () => {
    const steps = [step("a", null), step("orpheline", null, { title: "Perdue" })];
    refused({ steps, startStepId: "a" }, "steps.1", /« Perdue » n'est jamais atteinte/);
  });

  it("boucle sans contrôle (deux étapes de travail qui se renvoient la main)", () => {
    const steps = [step("a", "b"), step("b", "a")];
    refused({ steps, startStepId: "a" }, "steps.0", /boucle.*contrôle/i);
  });

  it("boucle sans contrôle (une étape qui se rappelle elle-même)", () => {
    refused({ steps: [step("a", "a")], startStepId: "a" }, "steps.0", /boucle.*contrôle/i);
  });

  it("boucle sans contrôle même si un contrôle existe ailleurs", () => {
    const check = step("c", null, {
      type: "check",
      onOk: { kind: "step", stepId: "a" },
      onKo: { kind: "end" },
    });
    const steps = [check, step("a", "b"), step("b", "a")];
    // L'erreur désigne une étape de la boucle (ici « a », la deuxième), pas le workflow entier.
    refused({ steps, startStepId: "c" }, "steps.1", /boucle.*contrôle/i);
  });

  it("identifiants d'étape en double ou invalides", () => {
    refused({ steps: [step("a", null), step("a", null)], startStepId: "a" }, "steps.1.id");
    refused({ steps: [step("a b!", null)], startStepId: "a b!" }, "steps.0.id");
    refused({ steps: [step("", null)], startStepId: "" }, "steps.0.id");
    refused({ steps: [step("x".repeat(41), null)], startStepId: "x".repeat(41) }, "steps.0.id");
  });

  it("titre ou consignes d'étape vides ou trop longs", () => {
    const only = (over: Partial<WorkflowStep>) => ({
      steps: [step("a", null, over)],
      startStepId: "a",
    });
    refused(only({ title: " " }), "steps.0.title");
    refused(only({ title: "x".repeat(MAX_STEP_TITLE_LENGTH + 1) }), "steps.0.title");
    refused(only({ instructions: " " }), "steps.0.instructions");
    refused(
      only({ instructions: "x".repeat(MAX_STEP_INSTRUCTIONS_LENGTH + 1) }),
      "steps.0.instructions",
    );
  });

  it("étape sans agent : à choisir, sur l'étape", () => {
    refused(
      { steps: [step("a", null, { agentId: null })], startStepId: "a" },
      "steps.0.agentId",
      /choisissez un destinataire/i,
    );
  });

  it("agent renvoyé (inconnu de l'entreprise) : sur l'étape", () => {
    refused(
      { steps: [step("a", null, { agentId: "parti" })], startStepId: "a" },
      "steps.0.agentId",
      /Agent renvoyé : choisissez-en un autre/,
    );
  });

  it("type d'étape inconnu", () => {
    const steps = [step("a", null, { type: "autre" as never })];
    refused({ steps, startStepId: "a" }, "steps.0.type");
  });

  it("limite de tours hors de 1 à 10, ou non entière", () => {
    refused({ maxLoops: 0 }, "maxLoops", /1 et 10/);
    refused({ maxLoops: 11 }, "maxLoops", /1 et 10/);
    refused({ maxLoops: 2.5 }, "maxLoops");
    refused({ maxLoops: Number.NaN }, "maxLoops");
  });

  it("n'expose que les champs connus d'une étape (les champs en trop sont écartés)", () => {
    const sneaky = { ...step("a", null), extra: "x" } as unknown as WorkflowStep;
    const result = create({ steps: [sneaky], startStepId: "a" });
    expect(result.ok && result.value.steps[0]).toEqual(step("a", null));
  });
});

describe("reviseWorkflow", () => {
  const stored = workflowFixture();

  it("applique les changements, garde l'identité et la date de création", () => {
    const result = reviseWorkflow(stored, { name: "Renommé", maxLoops: 5 }, 9, isAgent);
    expect(result).toMatchObject({
      ok: true,
      value: { id: "workflow-1", name: "Renommé", maxLoops: 5, createdAt: 1, updatedAt: 9 },
    });
    expect(result.ok && result.value.steps).toEqual(stored.steps);
  });

  it("revalide l'ensemble : une suite cassée est refusée", () => {
    const steps = [step("a", "fantome")];
    const result = reviseWorkflow(stored, { steps, startStepId: "a" }, 9, isAgent);
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "steps.0.next" } });
  });

  it("refuse de modifier un workflow par défaut (409 workflow_builtin)", () => {
    const builtin = workflowFixture({ origin: "builtin" });
    expect(reviseWorkflow(builtin, { name: "X" }, 9, isAgent)).toMatchObject({
      ok: false,
      error: { code: "workflow_builtin", message: expect.stringMatching(/dupliquez/i) },
    });
  });
});

describe("ensureWorkflowDeletable", () => {
  it("autorise un workflow personnel", () => {
    expect(ensureWorkflowDeletable(workflowFixture()).ok).toBe(true);
  });

  it("refuse un workflow par défaut (workflow_builtin)", () => {
    expect(ensureWorkflowDeletable(workflowFixture({ origin: "builtin" }))).toMatchObject({
      ok: false,
      error: { code: "workflow_builtin" },
    });
  });
});

describe("duplicateWorkflow", () => {
  it("copie un workflow par défaut en workflow personnel modifiable", () => {
    const builtin = workflowFixture({ id: "dev", origin: "builtin", createdAt: 0, updatedAt: 0 });
    const copy = duplicateWorkflow(builtin, { id: "w2", now: 7 });
    expect(copy).toMatchObject({
      id: "w2",
      origin: "custom",
      name: "Mon workflow (copie)",
      createdAt: 7,
      updatedAt: 7,
      startStepId: builtin.startStepId,
      maxLoops: builtin.maxLoops,
    });
    expect(copy.steps).toEqual(builtin.steps);
    expect(copy.steps).not.toBe(builtin.steps);
    expect(reviseWorkflow(copy, { name: "Mien" }, 8, isAgent).ok).toBe(true);
  });

  it("accepte un nom choisi (rogné) et tronque le nom par défaut à 80 caractères", () => {
    const source = workflowFixture();
    expect(duplicateWorkflow(source, { id: "w2", now: 7 }, "  Mien ").name).toBe("Mien");
    const long = workflowFixture({ name: "x".repeat(80) });
    expect(duplicateWorkflow(long, { id: "w2", now: 7 }).name).toHaveLength(80);
  });
});

describe("workflowAgentChecker : l'agent existe dans l'entreprise", () => {
  const agents = [agentFixture({ id: "dev" }), agentFixture({ id: "boss", kind: "ceo" })];
  const check = workflowAgentChecker(agents);

  it("accepte un agent embauché", () => {
    expect(check("dev")).toBe(true);
  });

  it("refuse un agent inconnu et le CEO (il ne tient pas d'étape)", () => {
    expect(check("parti")).toBe(false);
    expect(check("boss")).toBe(false);
  });
});

describe("stepsToRepair : les étapes dont l'agent est renvoyé ou à choisir (calcul, rien de stocké)", () => {
  const stored = workflowFixture();

  it("aucune quand chaque étape a un agent de l'entreprise", () => {
    expect(stepsToRepair(stored, () => true)).toEqual([]);
  });

  it("l'étape dont l'agent n'existe plus est à réparer (workflow conservé)", () => {
    const only = (id: string) => id === "agent-1";
    const steps = stored.steps.map((s, i) => (i === 1 ? { ...s, agentId: "parti" } : s));
    expect(stepsToRepair({ ...stored, steps }, only)).toEqual([1]);
  });

  it("une étape sans agent (ancien workflow à rôle) est à réparer", () => {
    const steps = stored.steps.map((s) => ({ ...s, agentId: null }));
    expect(stepsToRepair({ ...stored, steps }, () => true)).toEqual([0, 1, 2]);
  });

  it("un workflow par défaut est générique : jamais « à réparer »", () => {
    const steps = stored.steps.map((s) => ({ ...s, agentId: null }));
    expect(stepsToRepair({ ...stored, origin: "builtin", steps }, () => true)).toEqual([]);
  });
});

describe("workflows créés par un agent (#213)", () => {
  it("un workflow créé par l'utilisateur, copié ou par défaut n'a aucune trace d'agent", () => {
    const created = create({});
    expect(created.ok && created.value.createdByAgent).toBeNull();
    const copy = duplicateWorkflow(
      workflowFixture({
        createdByAgent: {
          agentId: "agent-1",
          sourceTaskId: "source",
          requestId: "req-1",
        },
      }),
      { id: "w2", now: 7 },
    );
    expect(copy.createdByAgent).toBeNull();
    for (const builtin of DEFAULT_WORKFLOWS) expect(builtin.createdByAgent).toBeNull();
  });

  it("une modification par l'utilisateur garde la trace de l'agent créateur", () => {
    const createdByAgent = { agentId: "agent-1", sourceTaskId: "source", requestId: "req-1" };
    const revised = reviseWorkflow(
      workflowFixture({ createdByAgent }),
      { name: "Autre" },
      9,
      isAgent,
    );
    expect(revised).toMatchObject({ ok: true, value: { name: "Autre", createdByAgent } });
  });

  it("les invariants partagés avec le bridge sont ceux du noyau partagé", () => {
    expect(MAX_WORKFLOW_STEPS).toBe(shared.MAX_WORKFLOW_STEPS);
    expect(MIN_MAX_LOOPS).toBe(shared.MIN_MAX_LOOPS);
    expect(MAX_MAX_LOOPS).toBe(shared.MAX_MAX_LOOPS);
    expect(DEFAULT_MAX_LOOPS).toBe(shared.DEFAULT_MAX_LOOPS);
    expect(MAX_WORKFLOW_DESCRIPTION_LENGTH).toBe(shared.MAX_WORKFLOW_DESCRIPTION_LENGTH);
  });
});

describe("étape confiée à un groupe (#417)", () => {
  const isGroup = (groupId: string) => groupId === "devs";
  const base = workflowFixture();
  const withFirst = (holder: Pick<WorkflowStep, "agentId" | "groupId">) => ({
    ...draftOf(base),
    steps: base.steps.map((step, index) => (index === 0 ? { ...step, ...holder } : step)),
  });
  const create = (holder: Pick<WorkflowStep, "agentId" | "groupId">) =>
    createWorkflow(creation, withFirst(holder), isAgent, isGroup);

  it("un agent ou un groupe ; une étape d'agent garde exactement sa forme d'avant", () => {
    const created = create({ agentId: null, groupId: "devs" });
    if (!created.ok) throw new Error(created.error.message);
    expect(created.value.steps[0]).toMatchObject({ agentId: null, groupId: "devs" });
    expect(created.value.steps[1]).toEqual(base.steps[1]);
    expect(create({ agentId: "agent-1", groupId: null })).toMatchObject({
      ok: true,
      value: { steps: base.steps },
    });
  });

  it("refuse les deux à la fois, un groupe inconnu, ou personne", () => {
    const field = "steps.0.agentId";
    expect(create({ agentId: "agent-1", groupId: "devs" })).toMatchObject({
      error: { code: "invalid", field, message: expect.stringMatching(/un agent ou un groupe/) },
    });
    expect(create({ agentId: null, groupId: "parti" })).toMatchObject({
      error: { code: "invalid", field, message: expect.stringMatching(/^Groupe supprimé/) },
    });
    expect(create({ agentId: null, groupId: null })).toMatchObject({ error: { field } });
    // Sans groupe connu, aucun n'est accepté.
    expect(
      createWorkflow(creation, withFirst({ agentId: null, groupId: "devs" }), isAgent).ok,
    ).toBe(false);
  });

  it("groupe supprimé : étape à réparer", () => {
    const steps = withFirst({ agentId: null, groupId: "devs" }).steps;
    expect(stepsToRepair({ origin: "custom", steps }, isAgent, isGroup)).toEqual([]);
    expect(stepsToRepair({ origin: "custom", steps }, isAgent, () => false)).toEqual([0]);
  });
});
