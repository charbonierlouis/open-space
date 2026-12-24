import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import {
  agentFixture,
  agentGroupFixture,
  officeFixture,
  workflowFixture,
} from "../../../../testing/organisation-fixtures";
import type { IdGenerator } from "../../application/ports";
import { DEFAULT_WORKFLOWS } from "../../domain/default-workflows";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const UNKNOWN = "20000000-0000-4000-8000-000000000000";

const call = (method: string, path: string, body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

const AGENT = "10000000-0000-4000-8000-000000000101";
const { name, description, steps: fixtureSteps, startStepId, maxLoops } = workflowFixture();
// Chaque étape désigne un agent de l'entreprise (un UUID : celui de l'agent embauché).
const steps = fixtureSteps.map((step) => ({ ...step, agentId: AGENT }));
const body = { name, description, steps, startStepId, maxLoops };

const world = () => createHttpWorld({ ids: new UuidSequence() });

const seeded = new WeakSet<object>();
async function seedAgent(w: ReturnType<typeof world>) {
  if (seeded.has(w)) return;
  seeded.add(w);
  await w.uowFor().run((tx) => tx.agents.save(agentFixture({ id: AGENT, officeId: null })));
}

async function created(w: ReturnType<typeof world>, over: object = {}) {
  await seedAgent(w);
  const response = await handlers.createWorkflow(
    call("POST", "/api/workflows", { ...body, ...over }),
    w.deps,
  );
  return { response, payload: await json(response) };
}

describe("GET /api/workflows", () => {
  it("liste les workflows par défaut, puis ceux de l'utilisateur", async () => {
    const w = world();
    await created(w);
    const response = await handlers.listWorkflows(call("GET", "/api/workflows"), w.deps);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { workflows } = await json(response);
    expect(workflows.map((x: { origin: string }) => x.origin)).toEqual([
      ...DEFAULT_WORKFLOWS.map(() => "builtin"),
      "custom",
    ]);
    expect(workflows[0]).toMatchObject({
      id: "dev-reviewed-tested",
      name: "Développement relu et testé",
      startStepId: "develop",
      maxLoops: 3,
    });
    expect(Object.keys(workflows[0]).sort()).toEqual(
      [
        "createdAt",
        "createdByAgent",
        "description",
        "id",
        "maxLoops",
        "name",
        "origin",
        "startStepId",
        "steps",
        "updatedAt",
      ].sort(),
    );
  });

  it("décrit chaque étape : titre, consignes, agent (nul pour un workflow par défaut), type et suites", async () => {
    const w = world();
    const { workflows } = await json(
      await handlers.listWorkflows(call("GET", "/api/workflows"), w.deps),
    );
    const review = workflows[1].steps.find((s: { id: string }) => s.id === "review");
    expect(review).toEqual({
      id: "review",
      type: "check",
      title: "Relecture du code",
      instructions: expect.any(String),
      agentId: null,
      onOk: { kind: "end" },
      onKo: { kind: "step", stepId: "fix" },
    });
    const develop = workflows[1].steps[0];
    expect(develop).toMatchObject({ type: "work", next: { kind: "step", stepId: "review" } });
    expect(develop).not.toHaveProperty("onOk");
  });
});

describe("POST /api/workflows", () => {
  it("crée un workflow personnel : 201, Location et workflow", async () => {
    const w = world();
    const { response, payload } = await created(w);
    expect(response.status).toBe(201);
    expect(response.headers.get("location")).toBe(`/api/workflows/${payload.workflow.id}`);
    expect(payload.workflow).toMatchObject({ origin: "custom", name: "Mon workflow", maxLoops: 3 });
  });

  it("description et limite de tours facultatives (valeurs par défaut)", async () => {
    const w = world();
    await seedAgent(w);
    const { description: _d, maxLoops: _m, ...minimal } = body;
    void _d;
    void _m;
    const response = await handlers.createWorkflow(call("POST", "/api/workflows", minimal), w.deps);
    expect(response.status).toBe(201);
    expect((await json(response)).workflow).toMatchObject({ description: "", maxLoops: 3 });
  });

  it("refuse un workflow incohérent : 422 avec le champ et un message clair", async () => {
    const w = world();
    const { response, payload } = await created(w, { startStepId: "fantome" });
    expect(response.status).toBe(422);
    expect(payload.error).toMatchObject({ code: "invalid", field: "startStepId" });
    expect(payload.error.message).toMatch(/départ/i);
  });

  it("refuse une suite inexistante, une étape inaccessible, une boucle sans contrôle", async () => {
    const w = world();
    const work = (id: string, next: string | null) => ({
      id,
      type: "work",
      title: `Étape ${id}`,
      instructions: "Travaille.",
      agentId: AGENT,
      next: next === null ? { kind: "end" } : { kind: "step", stepId: next },
    });
    for (const [steps, start, pattern] of [
      [[work("a", "fantome")], "a", /n'existe pas/],
      [[work("a", null), work("b", null)], "a", /jamais atteinte/],
      [[work("a", "b"), work("b", "a")], "a", /boucle sans contrôle/],
    ] as const) {
      const { response, payload } = await created(w, { steps, startStepId: start });
      expect(response.status).toBe(422);
      expect(payload.error.message).toMatch(pattern);
    }
  });

  it("refuse une forme invalide (type d'étape inconnu, suite mal formée) : 400", async () => {
    const w = world();
    const bad = [{ ...steps[0], type: "autre" }, steps[1], steps[2]];
    expect((await created(w, { steps: bad })).response.status).toBe(400);
    const noNext = [{ ...steps[0], next: { kind: "step" } }, steps[1], steps[2]];
    expect((await created(w, { steps: noNext })).response.status).toBe(400);
    const extra = [{ ...steps[0], surprise: 1 }, steps[1], steps[2]];
    expect((await created(w, { steps: extra })).response.status).toBe(400);
  });
});

describe("GET /api/workflows/:id", () => {
  it("renvoie un workflow par défaut ou personnel", async () => {
    const w = world();
    const { payload } = await created(w);
    const own = await handlers.getWorkflow(call("GET", "/x"), w.deps, {
      workflowId: payload.workflow.id,
    });
    expect((await json(own)).workflow.name).toBe("Mon workflow");
    const builtin = await handlers.getWorkflow(call("GET", "/x"), w.deps, {
      workflowId: "dev-reviewed",
    });
    expect((await json(builtin)).workflow).toMatchObject({ origin: "builtin" });
  });

  it("identifiant inconnu ou mal formé : 404", async () => {
    const w = world();
    for (const workflowId of [UNKNOWN, "pas-un-uuid"]) {
      const response = await handlers.getWorkflow(call("GET", "/x"), w.deps, { workflowId });
      expect(response.status).toBe(404);
      expect((await json(response)).error.code).toBe("not_found");
    }
  });
});

describe("PATCH /api/workflows/:id", () => {
  it("modifie un workflow personnel (champs partiels)", async () => {
    const w = world();
    const { payload } = await created(w);
    const response = await handlers.updateWorkflow(
      call("PATCH", "/x", { name: "Renommé", maxLoops: 5 }),
      w.deps,
      { workflowId: payload.workflow.id },
    );
    expect(response.status).toBe(200);
    expect((await json(response)).workflow).toMatchObject({ name: "Renommé", maxLoops: 5 });
  });

  it("refuse un résultat incohérent : 422", async () => {
    const w = world();
    const { payload } = await created(w);
    const response = await handlers.updateWorkflow(call("PATCH", "/x", { maxLoops: 11 }), w.deps, {
      workflowId: payload.workflow.id,
    });
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({ code: "invalid", field: "maxLoops" });
  });

  it("refuse un corps vide : 400", async () => {
    const w = world();
    const { payload } = await created(w);
    const response = await handlers.updateWorkflow(call("PATCH", "/x", {}), w.deps, {
      workflowId: payload.workflow.id,
    });
    expect(response.status).toBe(400);
  });

  it("refuse de modifier un workflow par défaut : 409 workflow_builtin explicite", async () => {
    const w = world();
    const response = await handlers.updateWorkflow(
      call("PATCH", "/x", { name: "Piraté" }),
      w.deps,
      { workflowId: "dev-reviewed" },
    );
    expect(response.status).toBe(409);
    const { error } = await json(response);
    expect(error.code).toBe("workflow_builtin");
    expect(error.message).toMatch(/dupliquez/i);
  });

  it("inconnu : 404", async () => {
    const w = world();
    const response = await handlers.updateWorkflow(call("PATCH", "/x", { name: "X" }), w.deps, {
      workflowId: UNKNOWN,
    });
    expect(response.status).toBe(404);
  });
});

describe("DELETE /api/workflows/:id", () => {
  it("supprime un workflow personnel : 204", async () => {
    const w = world();
    const { payload } = await created(w);
    const response = await handlers.deleteWorkflow(call("DELETE", "/x"), w.deps, {
      workflowId: payload.workflow.id,
    });
    expect(response.status).toBe(204);
    expect(w.uowFor().snapshot().workflows).toEqual([]);
  });

  it("refuse de supprimer un workflow par défaut : 409 workflow_builtin", async () => {
    const w = world();
    const response = await handlers.deleteWorkflow(call("DELETE", "/x"), w.deps, {
      workflowId: "dev-reviewed-tested",
    });
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("workflow_builtin");
  });

  it("inconnu : 404", async () => {
    const w = world();
    const response = await handlers.deleteWorkflow(call("DELETE", "/x"), w.deps, {
      workflowId: UNKNOWN,
    });
    expect(response.status).toBe(404);
  });
});

describe("POST /api/workflows/:id/duplicate", () => {
  it("duplique un workflow par défaut en workflow personnel modifiable : 201", async () => {
    const w = world();
    const response = await handlers.duplicateWorkflow(call("POST", "/x", {}), w.deps, {
      workflowId: "dev-reviewed-tested",
    });
    expect(response.status).toBe(201);
    const { workflow } = await json(response);
    expect(response.headers.get("location")).toBe(`/api/workflows/${workflow.id}`);
    expect(workflow).toMatchObject({
      origin: "custom",
      name: "Développement relu et testé (copie)",
      startStepId: "develop",
    });
    // La copie est à compléter : aucun agent n'est choisi, l'enregistrer exige un agent par étape.
    expect(workflow.steps.every((step: { agentId: unknown }) => step.agentId === null)).toBe(true);
    const edited = await handlers.updateWorkflow(call("PATCH", "/x", { name: "Mien" }), w.deps, {
      workflowId: workflow.id,
    });
    expect(edited.status).toBe(422);
    expect((await json(edited)).error).toMatchObject({ field: "steps.0.agentId" });
  });

  it("accepte un nom choisi ; refuse un nom vide (422) et un inconnu (404)", async () => {
    const w = world();
    const named = await handlers.duplicateWorkflow(
      call("POST", "/x", { name: "Ma version" }),
      w.deps,
      { workflowId: "dev-reviewed" },
    );
    expect((await json(named)).workflow.name).toBe("Ma version");
    const empty = await handlers.duplicateWorkflow(call("POST", "/x", { name: " " }), w.deps, {
      workflowId: "dev-reviewed",
    });
    expect(empty.status).toBe(422);
    const unknown = await handlers.duplicateWorkflow(call("POST", "/x", {}), w.deps, {
      workflowId: UNKNOWN,
    });
    expect(unknown.status).toBe(404);
  });
});

describe("étape confiée à un groupe (#417)", () => {
  const GROUP = "20000000-0000-4000-8000-000000000001";
  const withGroup = (groupId: unknown) => ({
    steps: steps.map((step) => ({ ...step, agentId: null, groupId })),
  });

  it("enregistrée puis relue avec son groupe", async () => {
    const w = world();
    await w.uowFor().run(async (tx) => {
      await tx.offices.save(officeFixture());
      await tx.agentGroups.save(agentGroupFixture({ id: GROUP, memberIds: [] }));
    });
    const { response, payload } = await created(w, withGroup(GROUP));
    expect(response.status).toBe(201);
    expect(payload.workflow.steps[0]).toMatchObject({ agentId: null, groupId: GROUP });
  });

  it("groupe inconnu : 422 sur l'étape ; mal formé : 400", async () => {
    const { response, payload } = await created(world(), withGroup(GROUP));
    expect(response.status).toBe(422);
    expect(payload.error).toMatchObject({ code: "invalid", field: "steps.0.agentId" });
    expect((await created(world(), withGroup(12))).response.status).toBe(400);
  });
});
