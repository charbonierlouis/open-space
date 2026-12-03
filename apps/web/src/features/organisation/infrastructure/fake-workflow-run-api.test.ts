import { describe, expect, it } from "vitest";
import { DEFAULT_WORKFLOWS } from "../domain/default-workflows";
import { workflowFixture } from "../../../testing/organisation-fixtures";
import { FakeWorkflowRunApi } from "./fake-workflow-run-api";

const mine = workflowFixture({ id: "mine" });
const repair = workflowFixture({
  id: "repair",
  steps: workflowFixture().steps.map((step) => ({ ...step, agentId: null })),
});

const setup = () =>
  new FakeWorkflowRunApi({
    workflows: [mine, repair, ...DEFAULT_WORKFLOWS],
    agentIds: ["agent-1"],
  });

describe("FakeWorkflowRunApi : se comporte comme le serveur", () => {
  it("lance un workflow de l'entreprise : exécution en attente de répartition, première étape", async () => {
    const api = setup();
    const launched = await api.launch("task-1", "mine");
    expect(launched).toMatchObject({
      ok: true,
      value: {
        taskId: "task-1",
        workflowId: "mine",
        status: "running",
        awaitingDispatch: true,
        current: true,
        currentStepId: "write",
        loops: 0,
        maxLoops: 3,
      },
    });
    expect(await api.get("task-1")).toEqual(launched);
  });

  it("un workflow par défaut n'est pas lançable (409 workflow_not_launchable)", async () => {
    expect(await setup().launch("task-1", DEFAULT_WORKFLOWS[0]!.id)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "workflow_not_launchable" },
    });
  });

  it("une étape sans agent est refusée en désignant l'étape (steps.0.agentId)", async () => {
    expect(await setup().launch("task-1", "repair")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "invalid", field: "steps.0.agentId" },
    });
  });

  it("workflow inconnu : unknown_reference sur workflowId", async () => {
    expect(await setup().launch("task-1", "absent")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "unknown_reference", field: "workflowId" },
    });
  });

  it("un second lancement est refusé tant que le premier est actif (workflow_run_active)", async () => {
    const api = setup();
    await api.launch("task-1", "mine");
    expect(await api.launch("task-1", "mine")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "workflow_run_active" },
    });
  });

  it("get sans exécution : succès avec null", async () => {
    expect(await setup().get("task-9")).toEqual({ ok: true, value: null });
  });

  it("arrêter : stopped(user) ; relancer hors pause : refusé", async () => {
    const api = setup();
    await api.launch("task-1", "mine");
    expect(await api.retry("task-1")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "invalid_transition" },
    });
    expect(await api.stop("task-1")).toMatchObject({
      ok: true,
      value: { status: "stopped", stopReason: "user" },
    });
  });

  it("retry et stop sans exécution : not_found", async () => {
    const api = setup();
    expect(await api.retry("t")).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await api.stop("t")).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("une panne programmée : toutes les opérations échouent avec elle", async () => {
    const api = new FakeWorkflowRunApi({ failure: { kind: "unavailable" } });
    expect(await api.get("t")).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(await api.launch("t", "mine")).toEqual({ ok: false, error: { kind: "unavailable" } });
  });

  it("`seed` permet de poser une exécution dans un état donné (en pause)", async () => {
    const api = setup();
    api.seed("task-1", { status: "paused", pauseMessage: "Interrompue." });
    expect(await api.retry("task-1")).toMatchObject({
      ok: true,
      value: { status: "running", awaitingDispatch: true, pauseMessage: null },
    });
  });
});
