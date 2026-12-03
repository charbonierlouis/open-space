import { describe, expect, it } from "vitest";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { agentFixture, workflowFixture } from "../../../testing/organisation-fixtures";
import { DEFAULT_WORKFLOWS } from "../domain/default-workflows";
import type { WorkflowDraft } from "../domain/workflow";
import { CreateWorkflow } from "./create-workflow";
import { DeleteWorkflow } from "./delete-workflow";
import { DuplicateWorkflow } from "./duplicate-workflow";
import { GetWorkflow } from "./get-workflow";
import { ListWorkflows } from "./list-workflows";
import { UpdateWorkflow } from "./update-workflow";

const draftOf = ({ name, description, steps, startStepId, maxLoops }: WorkflowDraft) => ({
  name,
  description,
  steps,
  startStepId,
  maxLoops,
});
const draft = draftOf(workflowFixture());

/** Un monde avec l'agent « agent-1 », qui tient les étapes de la fixture. */
async function worldWithAgent() {
  const world = createOrganisationWorld();
  await world.put({ agents: [agentFixture({ id: "agent-1", officeId: null })] });
  return world;
}

async function withStored(...workflows: ReturnType<typeof workflowFixture>[]) {
  const world = await worldWithAgent();
  await world.uow.run(async (tx) => {
    for (const workflow of workflows) await tx.workflows.save(workflow);
  });
  return world;
}

describe("CreateWorkflow", () => {
  it("enregistre un workflow personnel dans l'entreprise", async () => {
    const world = await worldWithAgent();
    const result = await new CreateWorkflow(...world.deps).execute(draft);
    expect(result).toMatchObject({
      ok: true,
      value: { id: "id-1", origin: "custom", name: "Mon workflow", createdAt: 1_000 },
    });
    expect(world.uow.snapshot().workflows).toHaveLength(1);
  });

  it("refuse un workflow incohérent sans rien enregistrer", async () => {
    const world = await worldWithAgent();
    const broken = { ...draft, startStepId: "fantome" };
    const result = await new CreateWorkflow(...world.deps).execute(broken);
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "startStepId" } });
    expect(world.uow.snapshot().workflows).toHaveLength(0);
  });

  it("chaque étape désigne un agent de l'entreprise : un agent inconnu ou le CEO est refusé, étape désignée", async () => {
    const world = await worldWithAgent();
    await world.put({ agents: [agentFixture({ id: "chef", kind: "ceo", officeId: null })] });
    const withAgent = (agentId: string | null) => ({
      ...draft,
      steps: draft.steps.map((step, i) => (i === 1 ? { ...step, agentId } : step)),
    });
    const create = new CreateWorkflow(...world.deps);
    for (const agentId of ["parti", "chef", null]) {
      expect(await create.execute(withAgent(agentId))).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "steps.1.agentId" },
      });
    }
    expect(world.uow.snapshot().workflows).toHaveLength(0);
  });
});

describe("ListWorkflows", () => {
  it("liste les workflows par défaut, puis ceux de l'entreprise dans l'ordre de création", async () => {
    const world = await withStored(
      workflowFixture({ id: "b", name: "Second", createdAt: 2 }),
      workflowFixture({ id: "a", name: "Premier", createdAt: 1 }),
    );
    const result = await new ListWorkflows(world.uow).execute();
    expect(result.ok && result.value.map((w) => [w.id, w.origin])).toEqual([
      ...DEFAULT_WORKFLOWS.map((w) => [w.id, "builtin"]),
      ["a", "custom"],
      ["b", "custom"],
    ]);
  });

  it("sans workflow personnel : les workflows par défaut seuls", async () => {
    const world = createOrganisationWorld();
    const result = await new ListWorkflows(world.uow).execute();
    expect(result.ok && result.value).toEqual([...DEFAULT_WORKFLOWS]);
  });
});

describe("GetWorkflow", () => {
  it("renvoie un workflow par défaut ou personnel", async () => {
    const world = await withStored(workflowFixture());
    const get = new GetWorkflow(world.uow);
    expect(await get.execute("dev-reviewed")).toMatchObject({
      ok: true,
      value: { origin: "builtin" },
    });
    expect(await get.execute("workflow-1")).toMatchObject({
      ok: true,
      value: { origin: "custom" },
    });
  });

  it("workflow inconnu : introuvable", async () => {
    const world = createOrganisationWorld();
    expect(await new GetWorkflow(world.uow).execute("fantome")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });
});

describe("UpdateWorkflow", () => {
  it("modifie un workflow personnel et date la modification", async () => {
    const world = await withStored(workflowFixture());
    world.clock.advance(500);
    const result = await new UpdateWorkflow(world.uow, world.clock).execute("workflow-1", {
      name: "Renommé",
      maxLoops: 4,
    });
    expect(result).toMatchObject({
      ok: true,
      value: { name: "Renommé", maxLoops: 4, createdAt: 1, updatedAt: 1_500 },
    });
    expect(world.uow.snapshot().workflows[0]).toMatchObject({ name: "Renommé", maxLoops: 4 });
  });

  it("refuse un résultat incohérent et garde l'ancien workflow", async () => {
    const world = await withStored(workflowFixture());
    const result = await new UpdateWorkflow(world.uow, world.clock).execute("workflow-1", {
      startStepId: "fantome",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(world.uow.snapshot().workflows[0]).toMatchObject({ startStepId: "write" });
  });

  it("refuse de modifier un workflow dont une étape garde un agent renvoyé, sans le corriger", async () => {
    const world = await withStored(workflowFixture());
    await world.uow.run((tx) => tx.agents.delete("agent-1"));
    const result = await new UpdateWorkflow(world.uow, world.clock).execute("workflow-1", {
      name: "Renommé",
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "steps.0.agentId" },
    });
    // Le workflow est conservé tel quel (« à réparer »), jamais supprimé avec l'agent.
    expect(world.uow.snapshot().workflows[0]).toMatchObject({ name: "Mon workflow" });
  });

  it("refuse un workflow par défaut (workflow_builtin) et un inconnu (not_found)", async () => {
    const world = createOrganisationWorld();
    const update = new UpdateWorkflow(world.uow, world.clock);
    expect(await update.execute("dev-reviewed", { name: "X" })).toMatchObject({
      ok: false,
      error: { code: "workflow_builtin" },
    });
    expect(await update.execute("fantome", { name: "X" })).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });
});

describe("DeleteWorkflow", () => {
  it("supprime un workflow personnel", async () => {
    const world = await withStored(workflowFixture());
    expect(await new DeleteWorkflow(world.uow).execute("workflow-1")).toMatchObject({ ok: true });
    expect(world.uow.snapshot().workflows).toHaveLength(0);
  });

  it("refuse un workflow par défaut (workflow_builtin) et un inconnu (not_found)", async () => {
    const world = await withStored(workflowFixture());
    const remove = new DeleteWorkflow(world.uow);
    expect(await remove.execute("dev-reviewed")).toMatchObject({
      ok: false,
      error: { code: "workflow_builtin" },
    });
    expect(await remove.execute("fantome")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(world.uow.snapshot().workflows).toHaveLength(1);
  });
});

describe("DuplicateWorkflow", () => {
  it("duplique un workflow par défaut en workflow personnel modifiable", async () => {
    const world = createOrganisationWorld();
    const result = await new DuplicateWorkflow(...world.deps).execute("dev-reviewed");
    expect(result).toMatchObject({
      ok: true,
      value: { id: "id-1", origin: "custom", name: "Développement relu (copie)", createdAt: 1_000 },
    });
    const stored = world.uow.snapshot().workflows;
    expect(stored).toHaveLength(1);
    // La copie est « à compléter » : aucun agent n'est choisi, l'enregistrer exige d'en désigner un par étape.
    expect(stored[0]?.steps.every((step) => step.agentId === null)).toBe(true);
    const edited = await new UpdateWorkflow(world.uow, world.clock).execute("id-1", {
      name: "Mon développement",
    });
    expect(edited).toMatchObject({ ok: false, error: { field: "steps.0.agentId" } });
  });

  it("duplique un workflow personnel, avec un nom choisi", async () => {
    const world = await withStored(workflowFixture());
    const result = await new DuplicateWorkflow(...world.deps).execute("workflow-1", "Variante");
    expect(result).toMatchObject({ ok: true, value: { name: "Variante", origin: "custom" } });
    expect(world.uow.snapshot().workflows).toHaveLength(2);
  });

  it("refuse un nom invalide et un workflow inconnu", async () => {
    const world = createOrganisationWorld();
    const duplicate = new DuplicateWorkflow(...world.deps);
    expect(await duplicate.execute("dev-reviewed", "  ")).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "name" },
    });
    expect(await duplicate.execute("fantome")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(world.uow.snapshot().workflows).toHaveLength(0);
  });
});
