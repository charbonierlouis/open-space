import { describe, expect, it } from "vitest";
import type { CompanyApiFailure } from "../application/company-api";
import type { WorkflowApi } from "../application/workflow-api";
import { FakeWorkflowApi } from "../infrastructure/fake-workflow-api";
import { findDefaultWorkflow } from "../domain/default-workflows";
import { err } from "../domain/result";
import { workflowRoleChecker } from "../domain/workflow-role";
import {
  addStep,
  applyTemplate,
  editorFromWorkflow,
  emptyEditor,
  setContinuation,
  updateStep,
  type EditorForm,
} from "./workflow-editor-view";
import { saveWorkflow } from "./workflow-save";
import { removeWorkflow, upsertWorkflow, workflowSections } from "./workflows-view";

const isRole = workflowRoleChecker([]);
const defaultWorkflow = (id: string) =>
  findDefaultWorkflow(id) as NonNullable<ReturnType<typeof findDefaultWorkflow>>;

/** Écrire -> relire ; si ce n'est pas bon, on réécrit. Bâti uniquement avec les gestes de l'éditeur. */
function recreated(): EditorForm {
  let form: EditorForm = { ...emptyEditor(), name: "Ma rédaction relue" };
  form = applyTemplate(form, 0, "write");
  form = addStep(form, "check");
  form = applyTemplate(form, 1, "review-text");
  return setContinuation(form, 1, "onKo", "step-1");
}

/** Un faux port qui compte ses appels : l'enregistrement d'un workflow incohérent ne doit rien envoyer. */
function spyApi(inner: WorkflowApi) {
  const calls: string[] = [];
  const api: WorkflowApi = {
    list: () => inner.list(),
    get: (id) => inner.get(id),
    create: (draft) => (calls.push("create"), inner.create(draft)),
    update: (id, changes) => (calls.push("update"), inner.update(id, changes)),
    remove: (id) => inner.remove(id),
    duplicate: (id, name) => inner.duplicate(id, name),
  };
  return { api, calls };
}

describe("saveWorkflow : enregistrer depuis l'éditeur", () => {
  it("création : le workflow recréé de zéro est enregistré et retrouvé dans « Mes workflows »", async () => {
    const fake = new FakeWorkflowApi();
    const saved = await saveWorkflow({ api: fake, form: recreated(), editing: null, isRole });
    expect(saved.ok).toBe(true);

    const listed = await fake.list();
    if (!listed.ok) throw new Error("liste");
    const sections = workflowSections(listed.value);
    expect(sections.mine.map((card) => card.name)).toEqual(["Ma rédaction relue"]);
    expect(sections.defaults.map((card) => card.name)).not.toContain("Ma rédaction relue");
  });

  it("modification : met à jour le workflow existant (sans en créer un second)", async () => {
    const fake = new FakeWorkflowApi();
    const first = await saveWorkflow({ api: fake, form: recreated(), editing: null, isRole });
    if (!first.ok) throw new Error("création");
    const form = { ...editorFromWorkflow(first.value), name: "Renommé" };
    const second = await saveWorkflow({ api: fake, form, editing: first.value, isRole });
    expect(second.ok && second.value.id).toBe(first.value.id);
    const listed = await fake.list();
    if (!listed.ok) throw new Error("liste");
    expect(workflowSections(listed.value).mine.map((card) => card.name)).toEqual(["Renommé"]);
  });

  it("workflow incohérent : rien n'est envoyé, l'erreur désigne l'étape à corriger", async () => {
    const { api, calls } = spyApi(new FakeWorkflowApi());
    const form = updateStep(recreated(), 1, { title: "" });
    const saved = await saveWorkflow({ api, form, editing: null, isRole });
    expect(calls).toEqual([]);
    expect(saved.ok).toBe(false);
    if (saved.ok) return;
    expect(saved.error).toMatchObject({ scope: "step", index: 1, field: "title" });
    expect(saved.error.summary).toMatch(/^Étape 2 : /);
  });

  it("refus du serveur avec un champ : placé sur l'étape concernée", async () => {
    const rejecting = new FakeWorkflowApi({
      kind: "rejected",
      code: "invalid",
      message: "Le rôle de « Relire » n'existe pas.",
      field: "steps.1.role",
    });
    const saved = await saveWorkflow({ api: rejecting, form: recreated(), editing: null, isRole });
    expect(saved.ok).toBe(false);
    if (!saved.ok) expect(saved.error).toMatchObject({ scope: "step", index: 1, field: "role" });
  });

  it("serveur indisponible ou session expirée : message clair sur le workflow", async () => {
    const down: CompanyApiFailure[] = [{ kind: "unavailable" }, { kind: "unauthenticated" }];
    for (const failure of down) {
      const saved = await saveWorkflow({
        api: new FakeWorkflowApi(failure),
        form: recreated(),
        editing: null,
        isRole,
      });
      expect(saved.ok).toBe(false);
      if (!saved.ok) {
        expect(saved.error.scope).toBe("workflow");
        expect(saved.error.summary).toMatch(/enregistr|session/i);
      }
    }
  });

  it("l'échec du port est rendu tel quel (jamais d'exception)", async () => {
    const api = new FakeWorkflowApi();
    api.create = async () => err({ kind: "unavailable" });
    const saved = await saveWorkflow({ api, form: recreated(), editing: null, isRole });
    expect(saved.ok).toBe(false);
  });
});

describe("saveWorkflow : un workflow par défaut ne s'enregistre pas", () => {
  it("refuse sans rien envoyer et le dit sur le workflow", async () => {
    const { api, calls } = spyApi(new FakeWorkflowApi());
    const builtin = defaultWorkflow("dev-reviewed");
    const form = editorFromWorkflow(builtin);
    const saved = await saveWorkflow({ api, form, editing: builtin, isRole });
    expect(calls).toEqual([]);
    expect(saved.ok).toBe(false);
    if (!saved.ok) {
      expect(saved.error.scope).toBe("workflow");
      expect(saved.error.summary).toMatch(/dupliquez/i);
    }
  });
});

describe("workflowSections : « Par défaut » et « Mes workflows »", () => {
  it("sépare les workflows par défaut (non modifiables) des miens (modifiables, supprimables)", async () => {
    const fake = new FakeWorkflowApi();
    await saveWorkflow({ api: fake, form: recreated(), editing: null, isRole });
    const listed = await fake.list();
    if (!listed.ok) throw new Error("liste");
    const { defaults, mine } = workflowSections(listed.value);
    expect(defaults.length).toBeGreaterThanOrEqual(3);
    expect(defaults.every((card) => !card.editable && !card.deletable)).toBe(true);
    expect(mine.every((card) => card.editable && card.deletable)).toBe(true);
  });

  it("résume chaque workflow : nombre d'étapes et de contrôles", async () => {
    const fake = new FakeWorkflowApi();
    const listed = await fake.list();
    if (!listed.ok) throw new Error("liste");
    const summaries = Object.fromEntries(
      workflowSections(listed.value).defaults.map((card) => [card.id, card.summary]),
    );
    expect(summaries["dev-reviewed"]).toBe("3 étapes dont 1 contrôle");
    expect(summaries["dev-reviewed-tested"]).toBe("7 étapes dont 3 contrôles");
  });

  it("upsertWorkflow ajoute puis remplace ; removeWorkflow retire", async () => {
    const fake = new FakeWorkflowApi();
    const saved = await saveWorkflow({ api: fake, form: recreated(), editing: null, isRole });
    if (!saved.ok) throw new Error("création");
    const added = upsertWorkflow([], saved.value);
    expect(added).toEqual([saved.value]);
    const renamed = { ...saved.value, name: "Autre" };
    expect(upsertWorkflow(added, renamed)).toEqual([renamed]);
    expect(removeWorkflow([renamed], renamed.id)).toEqual([]);
  });
});
