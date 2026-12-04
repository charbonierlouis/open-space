import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";
import { previewView, projectChoiceFor } from "../../ui/company-template-view";
import { toOfficeCards } from "../../ui/office-cards-view";
import type { IdGenerator } from "../../application/ports";
import type { CompanyTemplateView } from "../../application/company-template-api";

// Acceptation #138 : sans bridge, un nouvel utilisateur applique « Créateur de contenu ».
// Chaîne réelle : vue de l'écran des modèles -> POST /api/company/template -> bureaux sans projet
// -> cartes « Choisir un projet » ; puis la tâche attend, jamais envoyée, et le CEO reste intact.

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

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId() {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

async function appliedWithoutBridge() {
  const world = createHttpWorld({ ids: new UuidSequence() });
  const ceo = await world.seedCeo();
  const { templates } = await json(
    await handlers.listCompanyTemplates(call("GET", "/api/company-templates"), world.deps),
  );
  const content = templates.find((t: { id: string }) => t.id === "content") as CompanyTemplateView;
  // Écran des modèles sans bridge relié : sélecteur « Plus tard » seul, création possible.
  const select = projectChoiceFor({ linked: false, names: [] });
  expect(select.options).toEqual([{ value: "", label: "Plus tard" }]);
  const preview = previewView(content, {});
  expect(preview.canCreate).toBe(true);
  const response = await handlers.applyCompanyTemplate(
    call("POST", "/api/company/template", { templateId: "content", projects: preview.projects }),
    world.deps,
  );
  return { world, ceo, response };
}

describe("« Créateur de contenu » sans bridge relié (#138)", () => {
  it("crée 2 bureaux et 4 agents, chaque bureau invite à choisir un projet", async () => {
    const { world, ceo, response } = await appliedWithoutBridge();
    expect(response.status).toBe(201);
    expect(await json(response)).toEqual({ offices: 2, agents: 4 });
    const offices = await world.uowFor().run((tx) => tx.offices.list());
    const cards = toOfficeCards(offices, {});
    const standard = cards.filter((card) => card.kind === "standard");
    expect(standard).toHaveLength(2);
    expect(standard.every((card) => card.needsProject)).toBe(true);
    // Le bureau du CEO n'est pas cassé : aucune invitation « Choisir un projet ».
    expect(cards.find((card) => card.id === ceo.office.id)?.needsProject).toBe(false);
  });

  it("une tâche confiée à un de ces bureaux attend le projet : jamais réservée par le bridge", async () => {
    const { world, response } = await appliedWithoutBridge();
    expect(response.status).toBe(201);
    const agents = (await json(await handlers.listAgents(call("GET", "/api/agents"), world.deps)))
      .agents as { id: string; officeId: string; kind?: string }[];
    const worker = agents.find((agent) => agent.kind !== "ceo")!;
    const created = await handlers.createTask(
      call("POST", "/api/tasks", {
        officeId: worker.officeId,
        title: "Écrire un article",
        description: "Sujet libre",
        agentId: worker.id,
      }),
      world.deps,
    );
    expect(created.status, JSON.stringify(await created.clone().json())).toBe(201);
    const task = (await json(created)).task;
    const dispatched = await handlers.dispatchTasks(
      call("POST", "/api/tasks/dispatch", { capacity: 4 }),
      world.deps,
    );
    expect(await json(dispatched)).toEqual({ assignments: [] });
    const listed = (await json(await handlers.listTasks(call("GET", "/api/tasks"), world.deps)))
      .tasks as { id: string; status: string }[];
    expect(listed.find((t) => t.id === task.id)?.status).toBe("todo");

    // L'interface l'explique : « En attente : projet à choisir ».
    const offices = await world.uowFor().run((tx) => tx.offices.list());
    const bare = offices.find((office) => office.id === worker.officeId)!;
    expect(bare.workingDirectory).toBe("");
    expect(task.status).toBe("todo");
  });
});

describe("le bureau du CEO reste dans son circuit (#138)", () => {
  const WEB = "10000000-0000-4000-8000-000000000001";
  const CAMILLE = "10000000-0000-4000-8000-000000000002";
  const TASK = "10000000-0000-4000-8000-000000000004";

  it("sa tâche n'est pas envoyée ; confiée par le CEO à un bureau sans projet, elle attend le projet", async () => {
    const world = createHttpWorld();
    const ceo = await world.seedCeo();
    await world.uowFor().run(async (tx) => {
      await tx.offices.save(
        officeFixture({ id: WEB, name: "Studio", workingDirectory: "", slot: { x: 1, y: 0 } }),
      );
      await tx.agents.save(agentFixture({ id: CAMILLE, officeId: WEB }));
      await tx.tasks.save(
        taskFixture({ id: TASK, officeId: ceo.office.id, agentId: ceo.agent.id, status: "todo" }),
      );
    });
    const dispatch = async () =>
      json(
        await handlers.dispatchTasks(
          call("POST", "/api/tasks/dispatch", { capacity: 4 }),
          world.deps,
        ),
      );
    // Circuit CEO : attend sa répartition, jamais envoyée au bridge.
    expect(await dispatch()).toEqual({ assignments: [] });
    const assigned = await handlers.assignTaskFromCeo(
      call("POST", `/api/tasks/${TASK}/ceo-assignment`, { agentId: CAMILLE, reason: "Front" }),
      world.deps,
      { taskId: TASK },
    );
    expect(assigned.status).toBe(200);
    const [task] = await world.uowFor().run((tx) => tx.tasks.list());
    expect(task).toMatchObject({ officeId: WEB, agentId: CAMILLE, status: "todo" });
    // La délégation fonctionne, mais le bureau cible n'a pas de projet : toujours rien d'envoyé.
    expect(await dispatch()).toEqual({ assignments: [] });
    // Le projet choisi (modification du bureau) lève l'attente.
    const patched = await handlers.updateOffice(
      call("PATCH", `/api/offices/${WEB}`, { workingDirectory: "site" }),
      world.deps,
      { officeId: WEB },
    );
    expect(patched.status).toBe(200);
    const { assignments } = await dispatch();
    expect(assignments).toHaveLength(1);
    expect(assignments[0]).toMatchObject({ taskId: TASK, workingDirectory: "site" });
  });
});
