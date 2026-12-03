import { describe, expect, it } from "vitest";
import { findDefaultWorkflow } from "../domain/default-workflows";
import {
  DEFAULT_MAX_LOOPS,
  END,
  MAX_MAX_LOOPS,
  MAX_WORKFLOW_STEPS,
  thenStep,
  type WorkflowStep,
} from "../domain/workflow";
import { workflowRoleChecker } from "../domain/workflow-role";
import {
  addStep,
  canAddStep,
  canRemoveStep,
  focusAfterMove,
  focusAfterRemove,
  applyTemplate,
  continuationChoice,
  continuationFields,
  continuationOptions,
  editorFromWorkflow,
  emptyEditor,
  locateError,
  moveStep,
  removeStep,
  roleOptions,
  setContinuation,
  setMaxLoops,
  stepHeading,
  templatesFor,
  toDraft,
  updateStep,
  validateEditor,
  type EditorForm,
} from "./workflow-editor-view";

const isRole = workflowRoleChecker([]);

const filled = (form: EditorForm, index: number, title: string): EditorForm =>
  updateStep(form, index, { title, instructions: `Consignes de ${title}.` });

/** Un workflow valide à deux étapes : écrire, puis relire (si ce n'est pas bon, on réécrit). */
function twoSteps(): EditorForm {
  let form = { ...emptyEditor(), name: "Mon workflow" };
  form = filled(form, 0, "Écrire");
  form = addStep(form, "check");
  form = filled(form, 1, "Relire");
  return setContinuation(form, 1, "onKo", "step-1");
}

const defaultWorkflow = (id: string) =>
  findDefaultWorkflow(id) as NonNullable<ReturnType<typeof findDefaultWorkflow>>;

describe("emptyEditor : un nouveau workflow", () => {
  it("démarre avec une étape de travail vide et la limite de tours par défaut", () => {
    const form = emptyEditor();
    expect(form).toMatchObject({ name: "", description: "", maxLoops: DEFAULT_MAX_LOOPS });
    expect(form.steps).toHaveLength(1);
    expect(form.steps[0]).toMatchObject({
      id: "step-1",
      type: "work",
      title: "",
      instructions: "",
      next: END,
    });
  });
});

describe("addStep : ajouter une étape de travail ou de contrôle", () => {
  it("ajoute une étape de travail (rôle développeur) à la fin, avec un identifiant libre", () => {
    const form = addStep(emptyEditor(), "work");
    expect(form.steps.map((step) => step.id)).toEqual(["step-1", "step-2"]);
    expect(form.steps[1]).toMatchObject({ type: "work", role: "developer", next: END });
  });

  it("ajoute une étape de contrôle (rôle relecteur) dont les deux suites sont « Terminer »", () => {
    const form = addStep(emptyEditor(), "check");
    expect(form.steps[1]).toMatchObject({ type: "check", role: "reviewer", onOk: END, onKo: END });
  });

  it("enchaîne : la suite « Terminer » de la dernière étape pointe sur la nouvelle", () => {
    const form = addStep(emptyEditor(), "check");
    expect(form.steps[0]).toMatchObject({ next: thenStep("step-2") });
  });

  it("après un contrôle, « Si c'est bon » enchaîne ; « Si ce n'est pas bon » reste inchangé", () => {
    const form = addStep(addStep(emptyEditor(), "check"), "work");
    expect(form.steps[1]).toMatchObject({ onOk: thenStep("step-3"), onKo: END });
  });

  it("n'écrase pas une suite déjà choisie", () => {
    const base = setContinuation(emptyEditor(), 0, "next", "step-1");
    expect(addStep(base, "work").steps[0]).toMatchObject({ next: thenStep("step-1") });
  });

  it("reprend le plus petit identifiant libre", () => {
    const form = removeStep(addStep(addStep(emptyEditor(), "work"), "work"), 1);
    expect(addStep(form, "work").steps.map((step) => step.id)).toEqual([
      "step-1",
      "step-3",
      "step-2",
    ]);
  });
});

describe("removeStep : supprimer une étape", () => {
  it("retire l'étape et renvoie à « Terminer » les suites qui pointaient dessus", () => {
    let form = addStep(addStep(emptyEditor(), "check"), "work"); // 1 -> 2 (contrôle) -> ok 3
    form = setContinuation(form, 1, "onKo", "step-1");
    form = setContinuation(form, 2, "next", "step-2");
    const after = removeStep(form, 1); // supprime le contrôle
    expect(after.steps.map((step) => step.id)).toEqual(["step-1", "step-3"]);
    expect(after.steps[0]).toMatchObject({ next: END });
    expect(after.steps[1]).toMatchObject({ next: END });
  });

  it("une branche de contrôle qui pointait sur l'étape supprimée est renvoyée à « Terminer »", () => {
    let form = addStep(addStep(emptyEditor(), "work"), "check");
    form = setContinuation(form, 2, "onKo", "step-2");
    const after = removeStep(form, 1);
    expect(after.steps[1]).toMatchObject({ type: "check", onKo: END });
  });

  it("ne touche pas aux suites qui pointent ailleurs", () => {
    const form = addStep(addStep(emptyEditor(), "work"), "work");
    expect(removeStep(form, 2).steps[0]).toMatchObject({ next: thenStep("step-2") });
  });

  it("l'étape de départ suit : c'est toujours la première", () => {
    const form = addStep(emptyEditor(), "work");
    expect(toDraft(removeStep(form, 0)).startStepId).toBe("step-2");
  });

  it("un indice hors liste ne change rien", () => {
    const form = emptyEditor();
    expect(removeStep(form, 5)).toBe(form);
    expect(removeStep(form, -1)).toBe(form);
  });
});

describe("moveStep : réordonner (Monter / Descendre)", () => {
  const three = () => addStep(addStep(emptyEditor(), "work"), "work");
  const ids = (form: EditorForm) => form.steps.map((step) => step.id);

  it("monte une étape", () => {
    expect(ids(moveStep(three(), 2, "up"))).toEqual(["step-1", "step-3", "step-2"]);
  });

  it("descend une étape", () => {
    expect(ids(moveStep(three(), 0, "down"))).toEqual(["step-2", "step-1", "step-3"]);
  });

  it("la première ne monte pas, la dernière ne descend pas", () => {
    const form = three();
    expect(moveStep(form, 0, "up")).toBe(form);
    expect(moveStep(form, 2, "down")).toBe(form);
  });

  it("l'étape de départ est celle qui devient première", () => {
    expect(toDraft(moveStep(three(), 1, "up")).startStepId).toBe("step-2");
  });

  it("les suites suivent les identifiants, pas les positions", () => {
    const moved = moveStep(three(), 0, "down");
    expect(moved.steps[1]).toMatchObject({ id: "step-1", next: thenStep("step-2") });
  });
});

describe("updateStep, setContinuation, setMaxLoops", () => {
  it("change le titre, les consignes et le rôle d'une étape sans toucher aux autres", () => {
    const form = addStep(emptyEditor(), "work");
    const after = updateStep(form, 0, { title: "Écrire", role: "writer", instructions: "Rédige." });
    expect(after.steps[0]).toMatchObject({
      title: "Écrire",
      role: "writer",
      instructions: "Rédige.",
    });
    expect(after.steps[1]).toBe(form.steps[1]);
  });

  it("choisit « Terminer » ou une étape pour chaque suite", () => {
    let form = addStep(emptyEditor(), "check");
    form = setContinuation(form, 1, "onOk", "end");
    form = setContinuation(form, 1, "onKo", "step-1");
    expect(form.steps[1]).toMatchObject({ onOk: END, onKo: thenStep("step-1") });
  });

  it("refuse une suite qui n'existe pas pour ce type d'étape", () => {
    const form = emptyEditor();
    expect(setContinuation(form, 0, "onOk", "end")).toBe(form);
  });

  it("règle le nombre maximal de tours", () => {
    expect(setMaxLoops(emptyEditor(), 5).maxLoops).toBe(5);
  });
});

describe("libellés et choix des suites", () => {
  it("une étape de travail a « Ensuite », un contrôle « Si c'est bon » et « Si ce n'est pas bon »", () => {
    const form = addStep(emptyEditor(), "check");
    expect(continuationFields(form.steps[0] as WorkflowStep)).toEqual([
      { key: "next", label: "Ensuite →" },
    ]);
    expect(continuationFields(form.steps[1] as WorkflowStep)).toEqual([
      { key: "onOk", label: "Si c'est bon →" },
      { key: "onKo", label: "Si ce n'est pas bon →" },
    ]);
  });

  it("lit la suite choisie d'une étape : « end » ou l'identifiant de l'étape visée", () => {
    const form = setContinuation(addStep(emptyEditor(), "check"), 1, "onKo", "step-1");
    const [work, check] = form.steps as [WorkflowStep, WorkflowStep];
    expect(continuationChoice(work, "next")).toBe("step-2");
    expect(continuationChoice(check, "onOk")).toBe("end");
    expect(continuationChoice(check, "onKo")).toBe("step-1");
    expect(continuationChoice(work, "onKo")).toBe("end");
  });

  it("propose « Terminer » puis les autres étapes (pas l'étape elle-même), numérotées et titrées", () => {
    let form = addStep(addStep(emptyEditor(), "work"), "check");
    form = updateStep(form, 1, { title: "Relire" });
    expect(continuationOptions(form, 0)).toEqual([
      { value: "end", label: "Terminer" },
      { value: "step-2", label: "Étape 2 · Relire" },
      { value: "step-3", label: "Étape 3 · sans titre" },
    ]);
  });

  it("titre d'étape : numéro et sorte d'étape", () => {
    const form = addStep(emptyEditor(), "check");
    expect(stepHeading(form, 0)).toBe("Étape 1 · Travail");
    expect(stepHeading(form, 1)).toBe("Étape 2 · Contrôle");
  });
});

describe("modèles de consignes", () => {
  it("propose des modèles par sorte d'étape", () => {
    expect(templatesFor("work").map((template) => template.label)).toEqual([
      "Développer",
      "Rédiger",
      "Corriger",
    ]);
    expect(templatesFor("check").map((template) => template.label)).toEqual([
      "Relire le code",
      "Tester",
      "Relire le texte",
      "Vérifier la sécurité",
    ]);
  });

  it("chaque modèle donne une étape acceptée par le domaine (rôle connu, textes dans les limites)", () => {
    for (const type of ["work", "check"] as const) {
      // Un workflow d'une seule étape du type voulu : on retire la première, de travail.
      const single = removeStep(addStep(emptyEditor(), type), 0);
      for (const template of templatesFor(type)) {
        const form = { ...applyTemplate(single, 0, template.id), name: "Test" };
        expect(validateEditor(form, isRole).error, template.id).toBeNull();
      }
    }
  });

  it("sur une étape vierge : remplit le titre, le rôle et les consignes", () => {
    const form = applyTemplate(emptyEditor(), 0, "develop");
    expect(form.steps[0]).toMatchObject({
      title: "Développer",
      role: "developer",
      instructions: expect.stringContaining("code"),
    });
  });

  it("garde le titre déjà écrit", () => {
    const form = applyTemplate(updateStep(emptyEditor(), 0, { title: "Mon titre" }), 0, "write");
    expect(form.steps[0]).toMatchObject({ title: "Mon titre", role: "writer" });
  });

  it("ajoute au texte existant au lieu de l'écraser", () => {
    const base = updateStep(emptyEditor(), 0, { instructions: "Mes consignes." });
    const step = applyTemplate(base, 0, "develop").steps[0] as WorkflowStep;
    expect(step.instructions.startsWith("Mes consignes.\n\n")).toBe(true);
  });

  it("un modèle de contrôle n'est pas appliqué à une étape de travail", () => {
    const form = emptyEditor();
    expect(applyTemplate(form, 0, "review-code")).toBe(form);
  });
});

describe("roleOptions : les rôles d'agent proposés", () => {
  it("groupe les rôles courants, les métiers de la boutique et mes agents", () => {
    const groups = roleOptions([{ id: "custom-1", label: "Marie, relectrice" }]);
    expect(groups.map((group) => group.label)).toEqual([
      "Rôles courants",
      "Métiers de la boutique",
      "Mes agents",
    ]);
    expect(groups[0]?.options).toEqual([
      { value: "developer", label: "Développeur" },
      { value: "writer", label: "Rédacteur" },
    ]);
    expect(groups[2]?.options).toEqual([{ value: "custom-1", label: "Marie, relectrice" }]);
  });

  it("sans agent personnel, pas de groupe « Mes agents »", () => {
    expect(roleOptions([]).map((group) => group.label)).not.toContain("Mes agents");
  });

  it("chaque rôle proposé est accepté par le domaine", () => {
    const custom = [{ id: "custom-1", label: "Marie" }];
    const accepts = workflowRoleChecker(custom);
    const values = roleOptions(custom).flatMap((group) => group.options.map((o) => o.value));
    expect(values.length).toBeGreaterThan(5);
    expect(values.every(accepts)).toBe(true);
  });
});

describe("validateEditor : mêmes règles que le domaine, par étape", () => {
  it("un workflow cohérent donne le brouillon du domaine (textes rognés, départ = première étape)", () => {
    const result = validateEditor({ ...twoSteps(), name: "  Mon workflow  " }, isRole);
    expect(result.error).toBeNull();
    expect(result.draft).toMatchObject({ name: "Mon workflow", startStepId: "step-1" });
  });

  it("nom manquant : erreur du workflow, sur le champ nom", () => {
    const result = validateEditor({ ...twoSteps(), name: " " }, isRole);
    expect(result.draft).toBeNull();
    expect(result.error).toMatchObject({ scope: "workflow", field: "name" });
  });

  it("titre manquant : erreur sur l'étape concernée (numéro, identifiant, champ)", () => {
    const form = updateStep(twoSteps(), 1, { title: "" });
    expect(validateEditor(form, isRole).error).toMatchObject({
      scope: "step",
      index: 1,
      stepId: "step-2",
      field: "title",
      summary: expect.stringMatching(/^Étape 2 : .*titre/i),
    });
  });

  it("consignes manquantes : sur l'étape, champ consignes", () => {
    const form = updateStep(twoSteps(), 0, { instructions: "  " });
    expect(validateEditor(form, isRole).error).toMatchObject({
      scope: "step",
      index: 0,
      field: "instructions",
    });
  });

  it("rôle inconnu : sur l'étape, champ rôle", () => {
    const form = updateStep(twoSteps(), 1, { role: "inconnu" });
    expect(validateEditor(form, isRole).error).toMatchObject({
      scope: "step",
      index: 1,
      field: "role",
    });
  });

  it("étape jamais atteinte : sur cette étape", () => {
    // L'ajout enchaîne depuis le contrôle (« Si c'est bon » était « Terminer ») : on le défait.
    const added = filled(addStep(twoSteps(), "work"), 2, "Perdue");
    const lost = setContinuation(added, 1, "onOk", "end");
    const result = validateEditor(lost, isRole);
    expect(result.error).toMatchObject({ scope: "step", index: 2, stepId: "step-3" });
    expect(result.error?.summary).toMatch(/Étape 3 : .*jamais atteinte/);
  });

  it("boucle sans contrôle : sur une étape de la boucle", () => {
    let form = filled(addStep(emptyEditor(), "work"), 0, "A");
    form = filled(form, 1, "B");
    form = setContinuation(form, 1, "next", "step-1"); // A -> B -> A, sans contrôle
    const result = validateEditor({ ...form, name: "Boucle" }, isRole);
    expect(result.error).toMatchObject({ scope: "step", index: 0 });
    expect(result.error?.summary).toMatch(/boucle sans contrôle/i);
  });

  it("supprimer l'étape visée renvoie la branche à « Terminer » : le workflow reste cohérent", () => {
    const form = removeStep(twoSteps(), 0); // « Relire » seule ; sa branche « pas bon » pointait sur l'étape 1
    expect(form.steps[0]).toMatchObject({ onKo: END });
    expect(validateEditor(form, isRole).error).toBeNull();
  });

  it("nombre de tours hors de 1 à 10 : erreur du workflow, champ nombre de tours", () => {
    for (const value of [0, MAX_MAX_LOOPS + 1, 2.5, Number.NaN]) {
      const result = validateEditor(setMaxLoops(twoSteps(), value), isRole);
      expect(result.error).toMatchObject({ scope: "workflow", field: "maxLoops" });
    }
    expect(validateEditor(setMaxLoops(twoSteps(), MAX_MAX_LOOPS), isRole).error).toBeNull();
  });

  it("aucune étape : erreur du workflow, champ étapes", () => {
    const none = removeStep(removeStep(twoSteps(), 1), 0);
    expect(validateEditor(none, isRole).error).toMatchObject({ scope: "workflow", field: "steps" });
  });
});

describe("locateError : où afficher une erreur (domaine ou serveur)", () => {
  const form = twoSteps();

  it("steps.N.champ : l'étape N, son champ", () => {
    expect(locateError(form, { field: "steps.1.title", message: "Titre ?" })).toEqual({
      scope: "step",
      index: 1,
      stepId: "step-2",
      field: "title",
      message: "Titre ?",
      summary: "Étape 2 : Titre ?",
    });
  });

  it("steps.N : l'étape N, sans champ précis", () => {
    expect(locateError(form, { field: "steps.0", message: "Perdue." })).toMatchObject({
      scope: "step",
      index: 0,
      field: null,
    });
  });

  it("les suites d'une étape (next, onOk, onKo) sont des champs de l'étape", () => {
    expect(locateError(form, { field: "steps.1.onKo", message: "?" })).toMatchObject({
      scope: "step",
      field: "onKo",
    });
  });

  it("name, description, maxLoops, steps, startStepId : le workflow", () => {
    for (const field of ["name", "description", "maxLoops", "steps", "startStepId"]) {
      expect(locateError(form, { field, message: "Non." })).toEqual({
        scope: "workflow",
        field,
        message: "Non.",
        summary: "Non.",
      });
    }
  });

  it("étape inconnue ou champ absent : retombe sur le workflow", () => {
    expect(locateError(form, { field: "steps.9.title", message: "Non." })).toMatchObject({
      scope: "workflow",
    });
    expect(locateError(form, { field: undefined, message: "Non." })).toMatchObject({
      scope: "workflow",
      field: null,
    });
  });
});

describe("editorFromWorkflow : modifier un workflow existant", () => {
  it("reprend le nom, la description, les étapes et la limite de tours", () => {
    const source = defaultWorkflow("dev-reviewed");
    const form = editorFromWorkflow(source);
    expect(form).toMatchObject({
      name: source.name,
      description: source.description,
      maxLoops: source.maxLoops,
    });
    expect(form.steps).toEqual(source.steps);
    expect(validateEditor(form, isRole).error).toBeNull();
  });

  it("met l'étape de départ en premier (le départ est toujours la première étape)", () => {
    const form = editorFromWorkflow({ ...defaultWorkflow("dev-reviewed"), startStepId: "review" });
    expect(form.steps[0]?.id).toBe("review");
    expect(toDraft(form).startStepId).toBe("review");
  });
});

describe("recréer le workflow d'exemple (#16) de zéro", () => {
  it("produit un brouillon valide, de même structure que « Développement relu et testé »", () => {
    // Écrire -> Relecture -> Sécurité -> Tests ; chaque « pas bon » renvoie à un développeur, puis à la relecture.
    let form: EditorForm = { ...emptyEditor(), name: "Mon développement relu et testé" };
    form = applyTemplate(form, 0, "develop"); // step-1 : écrire
    form = addStep(form, "check"); // step-2 : relecture
    form = applyTemplate(form, 1, "review-code");
    form = addStep(form, "work"); // step-3 : corriger
    form = applyTemplate(form, 2, "fix");
    form = addStep(form, "check"); // step-4 : sécurité
    form = applyTemplate(form, 3, "security");
    form = addStep(form, "work"); // step-5 : corriger les failles
    form = applyTemplate(form, 4, "fix");
    form = addStep(form, "check"); // step-6 : tests
    form = applyTemplate(form, 5, "test");
    form = addStep(form, "work"); // step-7 : corriger les défauts
    form = applyTemplate(form, 6, "fix");

    form = setContinuation(form, 0, "next", "step-2");
    form = setContinuation(form, 1, "onOk", "step-4");
    form = setContinuation(form, 1, "onKo", "step-3");
    form = setContinuation(form, 2, "next", "step-2");
    form = setContinuation(form, 3, "onOk", "step-6");
    form = setContinuation(form, 3, "onKo", "step-5");
    form = setContinuation(form, 4, "next", "step-2");
    form = setContinuation(form, 5, "onOk", "end");
    form = setContinuation(form, 5, "onKo", "step-7");
    form = setContinuation(form, 6, "next", "step-2");

    const result = validateEditor(form, isRole);
    expect(result.error).toBeNull();

    const example = defaultWorkflow("dev-reviewed-tested");
    const outline = (steps: readonly WorkflowStep[]) =>
      steps.map((step) => `${step.type}:${step.role}`);
    // Mêmes sortes d'étapes et mêmes rôles, dans le même ordre (les identifiants sont ceux de l'éditeur).
    expect(outline(result.draft?.steps ?? [])).toEqual([
      "work:developer",
      "check:reviewer",
      "work:developer",
      "check:security-reviewer",
      "work:developer",
      "check:qa-tester",
      "work:developer",
    ]);
    expect(result.draft?.steps.filter((step) => step.type === "check")).toHaveLength(
      example.steps.filter((step) => step.type === "check").length,
    );
    expect(result.draft?.maxLoops).toBe(example.maxLoops);
  });
});

describe("focusAfterRemove : où va le focus quand une étape disparaît", () => {
  it("sur l'étape qui prend sa place (même numéro), sinon la précédente", () => {
    expect(focusAfterRemove(3, 0)).toEqual({ kind: "step", index: 0 });
    expect(focusAfterRemove(3, 1)).toEqual({ kind: "step", index: 1 });
    expect(focusAfterRemove(3, 2)).toEqual({ kind: "step", index: 1 });
  });

  it("sur « Ajouter une étape de travail » s'il ne reste aucune étape", () => {
    expect(focusAfterRemove(1, 0)).toEqual({ kind: "add" });
  });
});

describe("focusAfterMove : où va le focus après Monter / Descendre", () => {
  it("l'étape déplacée garde le focus sur le même bouton", () => {
    expect(focusAfterMove(5, 2, "up")).toEqual({ index: 1, control: "up" });
    expect(focusAfterMove(5, 2, "down")).toEqual({ index: 3, control: "down" });
  });

  it("arrivée à une extrémité (bouton désactivé) : le focus passe au bouton opposé", () => {
    expect(focusAfterMove(5, 1, "up")).toEqual({ index: 0, control: "down" });
    expect(focusAfterMove(5, 3, "down")).toEqual({ index: 4, control: "up" });
  });
});

describe("limites du nombre d'étapes", () => {
  it("on ne supprime pas la dernière étape", () => {
    expect(canRemoveStep(emptyEditor())).toBe(false);
    expect(canRemoveStep(addStep(emptyEditor(), "work"))).toBe(true);
  });

  it("on n'ajoute plus d'étape au maximum du domaine", () => {
    let form = emptyEditor();
    while (form.steps.length < MAX_WORKFLOW_STEPS) form = addStep(form, "work");
    expect(canAddStep(form)).toBe(false);
    expect(canAddStep(removeStep(form, 0))).toBe(true);
  });
});

describe("locateError : champ que l'éditeur n'affiche pas", () => {
  it("steps.N.id ou steps.N.type retombent sur le message de l'étape (sans champ)", () => {
    for (const bad of ["steps.1.id", "steps.1.type"]) {
      expect(locateError(twoSteps(), { field: bad, message: "Non." })).toMatchObject({
        scope: "step",
        index: 1,
        field: null,
      });
    }
  });
});
