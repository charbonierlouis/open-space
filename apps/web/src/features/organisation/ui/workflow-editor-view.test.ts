import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import { workflowSchema } from "./workflow-schema-view";
import { findDefaultWorkflow } from "../domain/default-workflows";
import {
  DEFAULT_MAX_LOOPS,
  END,
  MAX_MAX_LOOPS,
  MAX_WORKFLOW_STEPS,
  thenStep,
  type WorkflowStep,
} from "../domain/workflow";
import {
  addStep,
  canAddStep,
  canRemoveStep,
  focusAfterMove,
  focusAfterRemove,
  agentChoices,
  agentOptions,
  agentProblem,
  duplicateEditor,
  liveSchemaSource,
  continuationChoice,
  continuationFields,
  continuationOptions,
  editorFromWorkflow,
  emptyEditor,
  locateError,
  moveStep,
  removeStep,
  setContinuation,
  setMaxLoops,
  stepHeading,
  toDraft,
  updateStep,
  validateEditor,
  type EditorForm,
} from "./workflow-editor-view";

const isAgent = (agentId: string) => ["agent-1", "agent-2", "dev", "rev"].includes(agentId);

const filled = (form: EditorForm, index: number, title: string): EditorForm =>
  updateStep(form, index, { title, instructions: `Consignes de ${title}.`, agentId: "agent-1" });

/** Un workflow valide à deux étapes : écrire, puis relire (si ce n'est pas bon, on réécrit). */
function twoSteps(): EditorForm {
  let form = { ...emptyEditor(), name: "Mon workflow" };
  form = filled(form, 0, "Écrire");
  form = addStep(form, "check");
  form = filled(form, 1, "Relire");
  return setContinuation(form, 1, "onKo", "step-1");
}

const workflowFixtureOf = () => workflowFixture();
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
    expect(form.steps[1]).toMatchObject({ type: "work", agentId: null, next: END });
  });

  it("ajoute une étape de contrôle (rôle relecteur) dont les deux suites sont « Terminer »", () => {
    const form = addStep(emptyEditor(), "check");
    expect(form.steps[1]).toMatchObject({ type: "check", agentId: null, onOk: END, onKo: END });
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
    const after = updateStep(form, 0, {
      title: "Écrire",
      agentId: "agent-2",
      instructions: "Rédige.",
    });
    expect(after.steps[0]).toMatchObject({
      title: "Écrire",
      agentId: "agent-2",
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

describe("agentOptions : les agents de l'entreprise proposés pour une étape", () => {
  const agents = [
    {
      id: "dev",
      name: "Ada",
      jobTitle: "Développeuse",
      officeName: "Siège",
      kind: "agent" as const,
    },
    { id: "rev", name: "Léa", jobTitle: "Relectrice", officeName: null, kind: "agent" as const },
    { id: "boss", name: "Cléo", jobTitle: "CEO", officeName: "Siège", kind: "ceo" as const },
  ];

  it("liste nom, métier et bureau ; le CEO n'en tient pas", () => {
    const options = agentOptions(agents);
    expect(options.map((option) => option.value)).toEqual(["dev", "rev"]);
    expect(options[0]).toEqual({
      value: "dev",
      label: "Ada · Développeuse · Siège",
      disabled: false,
    });
  });

  it("un agent sans bureau est signalé et non choisissable (le moteur le refuserait)", () => {
    expect(agentOptions(agents)[1]).toEqual({
      value: "rev",
      label: "Léa · Relectrice · sans bureau (placez-la dans un bureau pour la choisir)",
      disabled: true,
    });
  });
});

describe("agentChoices : les agents de l'entreprise avec le nom de leur bureau", () => {
  it("associe chaque agent à son bureau (nul sans bureau) et garde le CEO pour que la liste le filtre", () => {
    const choices = agentChoices(
      [
        agentFixture({ id: "a", name: "Ada", role: "Développeuse", officeId: "o1" }),
        agentFixture({ id: "b", name: "Léa", role: "Relectrice", officeId: null }),
        agentFixture({ id: "c", name: "Cléo", role: "CEO", kind: "ceo", officeId: "o1" }),
      ],
      [officeFixture({ id: "o1", name: "Siège" })],
    );
    expect(choices).toEqual([
      { id: "a", name: "Ada", jobTitle: "Développeuse", officeName: "Siège", kind: "agent" },
      { id: "b", name: "Léa", jobTitle: "Relectrice", officeName: null, kind: "agent" },
      { id: "c", name: "Cléo", jobTitle: "CEO", officeName: "Siège", kind: "ceo" },
    ]);
  });
});

describe("agentProblem : l'état de l'agent d'une étape, étape par étape", () => {
  const step = (agentId: string | null) => ({ ...twoSteps().steps[0], agentId }) as WorkflowStep;

  it("aucun problème quand l'agent existe", () => {
    expect(agentProblem(step("agent-1"), isAgent)).toBeNull();
  });

  it("agent renvoyé : « Agent renvoyé : choisissez-en un autre »", () => {
    expect(agentProblem(step("parti"), isAgent)).toBe("Agent renvoyé : choisissez-en un autre");
  });

  it("sans agent (copie d'un workflow par défaut) : à choisir, le titre de l'étape sert d'indication", () => {
    expect(agentProblem(step(null), isAgent)).toBe("Choisissez un destinataire pour cette étape");
  });
});

describe("duplicateEditor : « Dupliquer » ouvre une copie à compléter", () => {
  it("copie d'un workflow par défaut : nom « (copie) », titres gardés, aucun agent, pas enregistrable", () => {
    const form = duplicateEditor(defaultWorkflow("dev-reviewed"));
    expect(form.name).toBe("Développement relu (copie)");
    expect(form.steps.map((step) => step.title)).toEqual(
      defaultWorkflow("dev-reviewed").steps.map((step) => step.title),
    );
    expect(form.steps.every((step) => step.agentId === null)).toBe(true);
    expect(validateEditor(form, isAgent).error).toMatchObject({
      scope: "step",
      index: 0,
      field: "agentId",
    });
  });

  it("copie d'un workflow de l'entreprise : garde les agents", () => {
    const form = duplicateEditor(workflowFixtureOf());
    expect(form.steps.every((step) => step.agentId === "agent-1")).toBe(true);
    expect(validateEditor(form, isAgent).error).toBeNull();
  });
});

describe("validateEditor : mêmes règles que le domaine, par étape", () => {
  it("un workflow cohérent donne le brouillon du domaine (textes rognés, départ = première étape)", () => {
    const result = validateEditor({ ...twoSteps(), name: "  Mon workflow  " }, isAgent);
    expect(result.error).toBeNull();
    expect(result.draft).toMatchObject({ name: "Mon workflow", startStepId: "step-1" });
  });

  it("nom manquant : erreur du workflow, sur le champ nom", () => {
    const result = validateEditor({ ...twoSteps(), name: " " }, isAgent);
    expect(result.draft).toBeNull();
    expect(result.error).toMatchObject({ scope: "workflow", field: "name" });
  });

  it("titre manquant : erreur sur l'étape concernée (numéro, identifiant, champ)", () => {
    const form = updateStep(twoSteps(), 1, { title: "" });
    expect(validateEditor(form, isAgent).error).toMatchObject({
      scope: "step",
      index: 1,
      stepId: "step-2",
      field: "title",
      summary: expect.stringMatching(/^Étape 2 : .*titre/i),
    });
  });

  it("consignes manquantes : sur l'étape, champ consignes", () => {
    const form = updateStep(twoSteps(), 0, { instructions: "  " });
    expect(validateEditor(form, isAgent).error).toMatchObject({
      scope: "step",
      index: 0,
      field: "instructions",
    });
  });

  it("agent renvoyé ou à choisir : sur l'étape, champ agent", () => {
    for (const agentId of ["parti", null]) {
      const form = updateStep(twoSteps(), 1, { agentId });
      expect(validateEditor(form, isAgent).error).toMatchObject({
        scope: "step",
        index: 1,
        field: "agentId",
      });
    }
  });

  it("étape jamais atteinte : sur cette étape", () => {
    // L'ajout enchaîne depuis le contrôle (« Si c'est bon » était « Terminer ») : on le défait.
    const added = filled(addStep(twoSteps(), "work"), 2, "Perdue");
    const lost = setContinuation(added, 1, "onOk", "end");
    const result = validateEditor(lost, isAgent);
    expect(result.error).toMatchObject({ scope: "step", index: 2, stepId: "step-3" });
    expect(result.error?.summary).toMatch(/Étape 3 : .*jamais atteinte/);
  });

  it("boucle sans contrôle : sur une étape de la boucle", () => {
    let form = filled(addStep(emptyEditor(), "work"), 0, "A");
    form = filled(form, 1, "B");
    form = setContinuation(form, 1, "next", "step-1"); // A -> B -> A, sans contrôle
    const result = validateEditor({ ...form, name: "Boucle" }, isAgent);
    expect(result.error).toMatchObject({ scope: "step", index: 0 });
    expect(result.error?.summary).toMatch(/boucle sans contrôle/i);
  });

  it("supprimer l'étape visée renvoie la branche à « Terminer » : le workflow reste cohérent", () => {
    const form = removeStep(twoSteps(), 0); // « Relire » seule ; sa branche « pas bon » pointait sur l'étape 1
    expect(form.steps[0]).toMatchObject({ onKo: END });
    expect(validateEditor(form, isAgent).error).toBeNull();
  });

  it("nombre de tours hors de 1 à 10 : erreur du workflow, champ nombre de tours", () => {
    for (const value of [0, MAX_MAX_LOOPS + 1, 2.5, Number.NaN]) {
      const result = validateEditor(setMaxLoops(twoSteps(), value), isAgent);
      expect(result.error).toMatchObject({ scope: "workflow", field: "maxLoops" });
    }
    expect(validateEditor(setMaxLoops(twoSteps(), MAX_MAX_LOOPS), isAgent).error).toBeNull();
  });

  it("aucune étape : erreur du workflow, champ étapes", () => {
    const none = removeStep(removeStep(twoSteps(), 1), 0);
    expect(validateEditor(none, isAgent).error).toMatchObject({
      scope: "workflow",
      field: "steps",
    });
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
    const agent = (i: number) => (i % 2 === 0 ? "dev" : "rev");
    let form: EditorForm = { ...emptyEditor(), name: "Mon développement relu et testé" };
    const kinds = ["work", "check", "work", "check", "work", "check", "work"] as const;
    for (const kind of kinds.slice(1)) form = addStep(form, kind);
    // step-1 : écrire ; 2 : relecture ; 3 : corriger ; 4 : sécurité ; 5 : corriger ; 6 : tests ; 7 : corriger.
    for (const [i, title] of [
      "Écrire",
      "Relecture",
      "Corriger",
      "Sécurité",
      "Corriger les failles",
      "Tests",
      "Corriger les défauts",
    ].entries()) {
      form = updateStep(form, i, {
        title,
        instructions: `Consignes : ${title}.`,
        agentId: agent(i),
      });
    }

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

    const result = validateEditor(form, isAgent);
    expect(result.error).toBeNull();

    const example = defaultWorkflow("dev-reviewed-tested");
    const outline = (steps: readonly WorkflowStep[]) => steps.map((step) => step.type);
    // Mêmes sortes d'étapes que l'exemple, dans le même ordre ; chaque étape désigne un agent.
    expect(outline(result.draft?.steps ?? [])).toEqual(outline(example.steps));
    expect(result.draft?.steps.every((step) => step.agentId !== null)).toBe(true);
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

describe("schéma en direct pendant l'édition", () => {
  it("part de la première étape et suit l'ordre de la liste", () => {
    const form = addStep(addStep(emptyEditor(), "check"), "work");
    const source = liveSchemaSource(form);
    expect(source.startStepId).toBe(form.steps[0]!.id);
    expect(source.steps).toEqual(form.steps);
  });

  it("donne un nom de repli tant que le nom n'est pas saisi", () => {
    expect(liveSchemaSource(emptyEditor()).name).toBe("nouveau workflow");
    expect(liveSchemaSource({ ...emptyEditor(), name: "  Relu  " }).name).toBe("Relu");
  });

  it("reflète aussitôt une étape déplacée ou une suite modifiée", () => {
    const form = addStep(emptyEditor(), "work");
    const second = form.steps[1]!;
    expect(liveSchemaSource(moveStep(form, 1, "up")).startStepId).toBe(second.id);
    const linked = setContinuation(form, 0, "next", second.id);
    expect(workflowSchema(liveSchemaSource(linked))[0]!.branches[0]!.target).toEqual({
      kind: "step",
      position: 2,
      title: "Étape sans titre",
    });
  });
});
