import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { MAX_TASK_FEEDBACK_LENGTH } from "../domain/task";
import { TaskCommandsFromBrowser } from "./task-commands-from-browser";

const office = officeFixture({ id: "o1" });
const rose = agentFixture({ id: "rose", name: "Rose", officeId: "o1" });
const backlog = taskFixture({ id: "t1", officeId: "o1", status: "backlog", agentId: null });

const setup = (tasks = [backlog]) => {
  const api = new FakeOrganisationApi({ offices: [office], agents: [rose], tasks });
  return { api, commands: new TaskCommandsFromBrowser(api) };
};

describe("TaskCommandsFromBrowser — créer", () => {
  it("sans agent, la tâche arrive dans le Backlog (aucune session)", async () => {
    const { api, commands } = setup([]);
    const result = await commands.create({ officeId: "o1", title: "  Tarifs ", description: "" });
    expect(result).toMatchObject({ ok: true, value: { status: "backlog", agentId: null } });
    expect(api.tasks).toHaveLength(1);
    expect(api.tasks[0]?.title).toBe("Tarifs");
  });

  it("avec un agent du bureau, la tâche est directement À faire", async () => {
    const { commands } = setup([]);
    const result = await commands.create({
      officeId: "o1",
      title: "Tarifs",
      description: "",
      agentId: "rose",
    });
    expect(result).toMatchObject({ ok: true, value: { status: "todo", agentId: "rose" } });
  });

  it("refuse un titre vide sans appel (même règle que le domaine)", async () => {
    const { api, commands } = setup([]);
    const result = await commands.create({ officeId: "o1", title: "  ", description: "" });
    expect(result).toMatchObject({ ok: false, error: { kind: "invalid", field: "title" } });
    expect(api.tasks).toHaveLength(0);
  });

  it("refuse une description trop longue sans appel", async () => {
    const { api, commands } = setup([]);
    const result = await commands.create({
      officeId: "o1",
      title: "T",
      description: "x".repeat(20_001),
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "invalid", field: "description" } });
    expect(api.tasks).toHaveLength(0);
  });
});

describe("TaskCommandsFromBrowser — modifier, confier, retirer, supprimer", () => {
  it("modifie le titre et la description", async () => {
    const { commands } = setup();
    const result = await commands.update("t1", { title: "Nouveau", description: "Détail" });
    expect(result).toMatchObject({ ok: true, value: { title: "Nouveau", description: "Détail" } });
  });

  it("refuse un titre vide sans appel, laisse passer un champ non modifié", async () => {
    const { api, commands } = setup();
    expect(await commands.update("t1", { title: "" })).toMatchObject({
      ok: false,
      error: { kind: "invalid", field: "title" },
    });
    expect(await commands.update("t1", { description: "ok" })).toMatchObject({ ok: true });
    expect(api.tasks[0]?.title).toBe("Écrire");
  });

  it("confie une tâche du Backlog à un agent : elle passe À faire", async () => {
    const { commands } = setup();
    expect(await commands.assign("t1", "rose")).toMatchObject({
      ok: true,
      value: { status: "todo", agentId: "rose" },
    });
  });

  it("retire l'agent : la tâche retourne dans le Backlog", async () => {
    const { commands } = setup([taskFixture({ id: "t1", officeId: "o1", agentId: "rose" })]);
    expect(await commands.unassign("t1")).toMatchObject({
      ok: true,
      value: { status: "backlog", agentId: null },
    });
  });

  it("retirer l'agent d'une tâche déjà dans le Backlog réussit (idempotent : un autre onglet l'a fait)", async () => {
    const { commands } = setup();
    expect(await commands.unassign("t1")).toMatchObject({
      ok: true,
      value: { id: "t1", status: "backlog" },
    });
  });

  it("garde le refus quand la tâche relue n'est pas dans le Backlog", async () => {
    const { commands } = setup([
      taskFixture({ id: "t1", officeId: "o1", agentId: "rose", status: "review" }),
    ]);
    expect(await commands.unassign("t1")).toMatchObject({ ok: false, error: { kind: "rejected" } });
  });

  it("garde le refus quand la relecture des tâches échoue", async () => {
    const { api, commands } = setup();
    api.listTasks = async () => ({ ok: false, error: { kind: "unavailable" } });
    expect(await commands.unassign("t1")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "invalid_transition" },
    });
  });

  it("supprime la tâche", async () => {
    const { api, commands } = setup();
    expect(await commands.remove("t1")).toEqual({ ok: true, value: undefined });
    expect(api.tasks).toEqual([]);
  });
});

describe("TaskCommandsFromBrowser — refus de l'API (message affichable) et pannes", () => {
  it("transmet le refus du domaine tel quel : code et message de l'API", async () => {
    const { commands } = setup([
      taskFixture({ id: "t1", officeId: "o1", status: "in_progress", agentId: "rose" }),
    ]);
    const result = await commands.assign("t1", "rose");
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "task_in_progress" },
    });
    expect(result.ok ? "" : "message" in result.error && result.error.message).toMatch(/en cours/);
  });

  it("une transition interdite est refusée avec le message de l'API", async () => {
    const { commands } = setup();
    const result = await commands.changeStatus("t1", { action: "approve" });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "invalid_transition" },
    });
  });

  it("signale « indisponible » quand l'API ne répond pas", async () => {
    const { api, commands } = setup();
    api.taskFailure = { kind: "unavailable" };
    expect(await commands.assign("t1", "rose")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("TaskCommandsFromBrowser — valider et redemander", () => {
  const review = taskFixture({
    id: "t1",
    officeId: "o1",
    status: "review",
    agentId: "rose",
    result: "Fait",
  });

  it("valide : la tâche est terminée", async () => {
    const { commands } = setup([review]);
    expect(await commands.changeStatus("t1", { action: "approve" })).toMatchObject({
      ok: true,
      value: { status: "done" },
    });
  });

  it("redemande avec un commentaire rogné : la tâche repasse À faire avec ce retour", async () => {
    const { commands } = setup([review]);
    const result = await commands.changeStatus("t1", {
      action: "rework",
      feedback: "  ajoute le SIRET ",
    });
    expect(result).toMatchObject({
      ok: true,
      value: { status: "todo", feedback: "ajoute le SIRET" },
    });
  });

  it("redemande sans commentaire", async () => {
    const { commands } = setup([review]);
    expect(await commands.changeStatus("t1", { action: "rework" })).toMatchObject({
      ok: true,
      value: { status: "todo", feedback: null },
    });
  });

  it("refuse un commentaire trop long sans appel", async () => {
    const { api, commands } = setup([review]);
    const result = await commands.changeStatus("t1", {
      action: "rework",
      feedback: "x".repeat(MAX_TASK_FEEDBACK_LENGTH + 1),
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "invalid", field: "feedback" } });
    expect(api.tasks[0]?.status).toBe("review");
  });
});
