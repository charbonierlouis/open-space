import {
  MAX_AGENT_WORKFLOW_INPUT_BYTES,
  MAX_ORGANISATION_FIELD_LENGTH,
  MAX_WORKFLOW_DESCRIPTION_LENGTH,
  MAX_WORKFLOW_STEPS,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { organisationContext, workflowDraftInput } from "../../testing/organisation-fixtures";
import { validateAgentWorkflowCreation, validateAgentWorkflowStart } from "./agent-workflow-action";

const context = organisationContext();
const draft = (over: Record<string, unknown> = {}) => ({ ...workflowDraftInput, ...over });
const step = (over: Record<string, unknown> = {}) => ({ ...workflowDraftInput.steps[0], ...over });
const refused = (raw: unknown, pattern: RegExp) =>
  expect(validateAgentWorkflowCreation(raw, context)).toMatchObject({
    ok: false,
    message: expect.stringMatching(pattern),
  });

describe("validateAgentWorkflowCreation (#213)", () => {
  it("mesure aussi la taille après neutralisation des caractères de contrôle", () => {
    const raw = draft({ steps: [step({ instructions: "\u0001".repeat(9_000) })] });
    expect(new TextEncoder().encode(JSON.stringify(raw)).length).toBeLessThan(
      MAX_AGENT_WORKFLOW_INPUT_BYTES,
    );
    const result = validateAgentWorkflowCreation(raw, context);
    expect(result).toMatchObject({
      ok: false,
      message: expect.stringMatching(/volumineu.*neutralis|neutralis.*volumineu/),
    });
  });

  it("accepte un brouillon complet et le rend tel quel", () => {
    expect(validateAgentWorkflowCreation(workflowDraftInput, context)).toEqual({
      ok: true,
      action: { kind: "create_workflow", ...workflowDraftInput },
    });
  });

  it('complète la description ("") et maxLoops (3) absents', () => {
    const minimal = { ...workflowDraftInput, description: undefined, maxLoops: undefined };
    expect(validateAgentWorkflowCreation(minimal, context)).toMatchObject({
      ok: true,
      action: { description: "", maxLoops: 3 },
    });
  });

  it("retire les champs superflus (du brouillon, des étapes et des suites)", () => {
    const result = validateAgentWorkflowCreation(
      draft({
        extra: 1,
        steps: [
          step({ extra: 2, next: { kind: "end", extra: 3 }, onOk: { kind: "end" } }),
          workflowDraftInput.steps[1],
        ],
      }),
      context,
    );
    expect(result).toMatchObject({ ok: true });
    expect(JSON.stringify(result)).not.toMatch(/extra|onOk":\{"kind":"end"\},"id":"s1"/);
    expect(result.ok && result.action.steps[0]).toEqual({
      id: "s1",
      type: "work",
      title: "Écrire",
      instructions: "Écris le texte",
      agentId: "a2",
      next: { kind: "end" },
    });
  });

  it("rogne et neutralise les textes ; les consignes gardent leurs sauts de ligne", () => {
    const result = validateAgentWorkflowCreation(
      draft({
        name: "  Rédac\u202etion \n",
        steps: [
          step({
            title: "Écrire\u0000",
            instructions: "ligne 1\nligne 2\u202e",
            next: { kind: "end" },
          }),
        ],
      }),
      context,
    );
    expect(result).toMatchObject({
      ok: true,
      action: {
        name: "Rédac[U+202E]tion",
        steps: [{ title: "Écrire[U+0000]", instructions: "ligne 1\nligne 2[U+202E]" }],
      },
    });
  });

  it.each([
    ["non objet", "texte"],
    ["tableau", []],
    ["null", null],
  ])("entrée %s : refusée", (_n, raw) => refused(raw, /objet/));

  it("entrée de plus de 64 Kio : refusée ; entre 16 et 64 Kio : acceptée", () => {
    refused(
      draft({ steps: [step({ instructions: "x".repeat(MAX_AGENT_WORKFLOW_INPUT_BYTES) })] }),
      /volumineuse/,
    );
    const big = draft({
      steps: [step({ instructions: "x".repeat(30_000), next: { kind: "end" } })],
    });
    expect(validateAgentWorkflowCreation(big, context)).toMatchObject({ ok: true });
  });

  it("entrée non sérialisable : refusée", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    refused(cyclic, /volumineuse|sérialis/);
  });

  it.each([
    ["nom absent", { name: undefined }, /nom/],
    ["nom vide", { name: "  " }, /nom/],
    ["nom non textuel", { name: 3 }, /nom/],
    ["description non textuelle", { description: 3 }, /description/],
    [
      "description trop longue",
      { description: "d".repeat(MAX_WORKFLOW_DESCRIPTION_LENGTH + 1) },
      /description/,
    ],
    ["startStepId absent", { startStepId: undefined }, /startStepId/],
    ["startStepId vide", { startStepId: "" }, /startStepId/],
    ["startStepId non textuel", { startStepId: 1 }, /startStepId/],
    ["maxLoops non entier", { maxLoops: 2.5 }, /maxLoops/],
    ["maxLoops textuel", { maxLoops: "3" }, /maxLoops/],
    ["steps absent", { steps: undefined }, /étapes/],
    ["steps non tableau", { steps: "s1" }, /étapes/],
    ["steps vide", { steps: [] }, /étapes/],
    [
      "plus de 20 étapes",
      {
        steps: Array.from({ length: MAX_WORKFLOW_STEPS + 1 }, (_, i) =>
          step({ id: `s${i}`, next: { kind: "end" } }),
        ),
      },
      /étapes/,
    ],
  ])("%s : refusé avec un message clair", (_n, over, pattern) => {
    refused(draft(over), pattern);
  });

  it("accepte exactement 20 étapes et une description de 500 caractères", () => {
    const steps = Array.from({ length: MAX_WORKFLOW_STEPS }, (_, i) =>
      step({ id: `s${i}`, next: { kind: "end" } }),
    );
    expect(
      validateAgentWorkflowCreation(
        draft({
          steps,
          startStepId: "s0",
          description: "d".repeat(MAX_WORKFLOW_DESCRIPTION_LENGTH),
        }),
        context,
      ),
    ).toMatchObject({ ok: true });
  });

  it("maxLoops hors de 1 à 10 : transmis, le serveur décide (premier refus du domaine)", () => {
    for (const maxLoops of [0, 11]) {
      expect(validateAgentWorkflowCreation(draft({ maxLoops }), context)).toMatchObject({
        ok: true,
        action: { maxLoops },
      });
    }
  });

  it.each([
    ["étape non objet", [3], /étape 1/],
    ["id absent", [step({ id: undefined })], /id/],
    ["id vide", [step({ id: "" })], /id/],
    ["id trop long", [step({ id: "i".repeat(MAX_ORGANISATION_FIELD_LENGTH + 1) })], /id/],
    ["type inconnu", [step({ type: "loop" })], /type/],
    ["titre absent", [step({ title: undefined })], /titre/],
    ["consignes absentes", [step({ instructions: undefined })], /consignes/],
    ["agent absent", [step({ agentId: undefined })], /agentId|agent/],
    ["agent hors de l'équipe", [step({ agentId: "inconnu" })], /équipe/],
    ["étape de travail sans suite", [step({ next: undefined })], /next|suite/],
    ["suite sans kind", [step({ next: {} })], /suite/],
    ["suite de sorte inconnue", [step({ next: { kind: "loop" } })], /suite/],
    ["suite vers une étape sans stepId", [step({ next: { kind: "step" } })], /suite/],
    ["suite non objet", [step({ next: "end" })], /suite/],
    ["contrôle sans onOk", [{ ...workflowDraftInput.steps[1], onOk: undefined }], /onOk|suite/],
    ["contrôle sans onKo", [{ ...workflowDraftInput.steps[1], onKo: undefined }], /onKo|suite/],
  ])("%s : refusée", (_n, steps, pattern) => {
    refused(draft({ steps }), pattern);
  });

  it("le message de refus ne reprend jamais la valeur fournie", () => {
    const secret = "secret-à-ne-pas-reprendre";
    for (const raw of [
      draft({ steps: [step({ agentId: secret })] }),
      draft({ steps: [step({ type: secret })] }),
      draft({ startStepId: 3, name: secret, description: 3 }),
    ]) {
      const result = validateAgentWorkflowCreation(raw, context);
      expect(result.ok).toBe(false);
      expect(JSON.stringify(result)).not.toContain(secret);
    }
  });

  it("indique à quelle étape se rapporte le refus", () => {
    refused(
      draft({ steps: [workflowDraftInput.steps[0], step({ id: "s2", agentId: "zz" })] }),
      /étape 2/,
    );
  });
});

describe("validateAgentWorkflowStart (#213)", () => {
  it("accepte workflowId et taskId, retire le superflu", () => {
    expect(
      validateAgentWorkflowStart({ workflowId: " w1 ", taskId: "t9", extra: 1 }, "t1"),
    ).toEqual({ ok: true, action: { kind: "start_workflow", workflowId: "w1", taskId: "t9" } });
  });

  it.each([
    ["non objet", 3, /objet/],
    ["workflowId absent", { taskId: "t9" }, /workflowId/],
    ["workflowId vide", { workflowId: "", taskId: "t9" }, /workflowId/],
    ["workflowId non textuel", { workflowId: 1, taskId: "t9" }, /workflowId/],
    [
      "workflowId trop long",
      { workflowId: "w".repeat(MAX_ORGANISATION_FIELD_LENGTH + 1), taskId: "t9" },
      /workflowId/,
    ],
    ["taskId absent", { workflowId: "w1" }, /taskId/],
    ["taskId vide", { workflowId: "w1", taskId: " " }, /taskId/],
    ["taskId avec caractère de contrôle", { workflowId: "w1", taskId: "t\n9" }, /taskId/],
    [
      "taskId trop long",
      { workflowId: "w1", taskId: "t".repeat(MAX_ORGANISATION_FIELD_LENGTH + 1) },
      /taskId/,
    ],
    ["taskId = tâche source", { workflowId: "w1", taskId: "t1" }, /source|en cours|ta tâche/i],
  ])("%s : refusé", (_n, raw, pattern) => {
    expect(validateAgentWorkflowStart(raw, "t1")).toMatchObject({
      ok: false,
      message: expect.stringMatching(pattern),
    });
  });
});
