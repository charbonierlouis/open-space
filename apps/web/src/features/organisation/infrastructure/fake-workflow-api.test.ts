import { describe, expect, it } from "vitest";
import { workflowFixture } from "../../../testing/organisation-fixtures";
import { DEFAULT_WORKFLOWS } from "../domain/default-workflows";
import { FakeWorkflowApi } from "./fake-workflow-api";

const { name, description, steps, startStepId, maxLoops } = workflowFixture();
const draft = { name, description, steps, startStepId, maxLoops };

describe("FakeWorkflowApi : se comporte comme le serveur", () => {
  it("liste les workflows par défaut, puis ceux qu'on crée", async () => {
    const api = new FakeWorkflowApi();
    const created = await api.create(draft);
    expect(created).toMatchObject({ ok: true, value: { origin: "custom", name: "Mon workflow" } });
    const listed = await api.list();
    expect(listed.ok && listed.value.map((w) => w.origin)).toEqual([
      ...DEFAULT_WORKFLOWS.map(() => "builtin"),
      "custom",
    ]);
  });

  it("refuse un workflow incohérent comme le domaine (rejected, champ et message)", async () => {
    const api = new FakeWorkflowApi();
    expect(await api.create({ ...draft, startStepId: "fantome" })).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "invalid", field: "startStepId" },
    });
  });

  it("refuse une étape dont l'agent n'existe pas dans l'entreprise (rejected, étape désignée)", async () => {
    const api = new FakeWorkflowApi(null, ["agent-2"]);
    expect(await api.create(draft)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "invalid", field: "steps.0.agentId" },
    });
  });

  it("modifie et supprime un workflow personnel, refuse un workflow par défaut (workflow_builtin)", async () => {
    const api = new FakeWorkflowApi();
    const created = await api.create(draft);
    const id = created.ok ? created.value.id : "";
    expect(await api.update(id, { name: "Renommé" })).toMatchObject({
      ok: true,
      value: { name: "Renommé" },
    });
    expect(await api.update("dev-reviewed", { name: "X" })).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "workflow_builtin" },
    });
    expect(await api.remove("dev-reviewed")).toMatchObject({
      ok: false,
      error: { code: "workflow_builtin" },
    });
    expect(await api.remove(id)).toEqual({ ok: true, value: undefined });
    expect(await api.get(id)).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("duplique un workflow par défaut en workflow personnel modifiable", async () => {
    const api = new FakeWorkflowApi();
    const copy = await api.duplicate("dev-reviewed");
    expect(copy).toMatchObject({
      ok: true,
      value: { origin: "custom", name: "Développement relu (copie)" },
    });
    expect(await api.duplicate("fantome")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });

  it("peut échouer à la demande", async () => {
    const api = new FakeWorkflowApi({ kind: "unavailable" });
    expect(await api.list()).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(await api.create(draft)).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(await api.duplicate("dev-reviewed")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
