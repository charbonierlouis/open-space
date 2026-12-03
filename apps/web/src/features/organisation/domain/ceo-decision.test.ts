import { describe, expect, it } from "vitest";
import {
  MAX_CEO_REASON_LENGTH,
  MAX_CEO_REFORMULATED_PROMPT_LENGTH,
  MAX_CEO_SUGGESTED_ROLE_LENGTH,
} from "@open-space/shared/domain";
import { agentFixture, taskFixture } from "../../../testing/organisation-fixtures";
import {
  USER_CHOICE_REASON,
  delegateCeoTask,
  readCeoDecisionSource,
  validateCeoDecision,
} from "./ceo-decision";

const ceo = agentFixture({ id: "ceo", kind: "ceo", officeId: "office-ceo" });
const camille = agentFixture({ id: "camille", name: "Camille", officeId: "office-web" });
const loose = agentFixture({ id: "loose", officeId: null });
const agents = [ceo, camille, loose];

const assign = (override: Record<string, unknown> = {}) =>
  ({ kind: "assign", agentId: "camille", reason: "Elle connaît le front.", ...override }) as const;

describe("validateCeoDecision : assign", () => {
  it("accepte un agent de l'entreprise (hors CEO, avec un bureau) et rogne les textes", () => {
    const result = validateCeoDecision(
      assign({ reason: "  Elle connaît le front. ", reformulatedPrompt: "  Corriger.  " }),
      agents,
    );
    expect(result).toEqual({
      ok: true,
      value: {
        kind: "assign",
        agentId: "camille",
        reason: "Elle connaît le front.",
        reformulatedPrompt: "Corriger.",
      },
    });
  });

  it("une consigne vide ou blanche est absente de la décision validée", () => {
    const result = validateCeoDecision(assign({ reformulatedPrompt: "   " }), agents);
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && "reformulatedPrompt" in result.value).toBe(false);
  });

  it.each([
    ["justification vide", assign({ reason: "  " }), "reason"],
    [
      "justification trop longue",
      assign({ reason: "x".repeat(MAX_CEO_REASON_LENGTH + 1) }),
      "reason",
    ],
    [
      "consigne trop longue",
      assign({ reformulatedPrompt: "x".repeat(MAX_CEO_REFORMULATED_PROMPT_LENGTH + 1) }),
      "reformulatedPrompt",
    ],
  ])("refuse : %s", (_name, decision, field) => {
    expect(validateCeoDecision(decision, agents)).toMatchObject({
      ok: false,
      error: { code: "invalid", field },
    });
  });

  it("accepte les bornes exactes", () => {
    expect(
      validateCeoDecision(
        assign({
          reason: "x".repeat(MAX_CEO_REASON_LENGTH),
          reformulatedPrompt: "y".repeat(MAX_CEO_REFORMULATED_PROMPT_LENGTH),
        }),
        agents,
      ),
    ).toMatchObject({ ok: true });
  });

  it("refuse un agent inconnu (unknown_reference)", () => {
    expect(validateCeoDecision(assign({ agentId: "ghost" }), agents)).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "agentId" },
    });
  });

  it("refuse le CEO lui-même", () => {
    expect(validateCeoDecision(assign({ agentId: "ceo" }), agents)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "agentId" },
    });
  });

  it("refuse un agent sans bureau", () => {
    expect(validateCeoDecision(assign({ agentId: "loose" }), agents)).toMatchObject({
      ok: false,
      error: { code: "agent_not_in_office" },
    });
  });
});

describe("validateCeoDecision : hire", () => {
  it("accepte une suggestion d'embauche (rôle rogné)", () => {
    expect(
      validateCeoDecision(
        { kind: "hire", suggestedRole: " Designer UI ", reason: "Personne." },
        [],
      ),
    ).toEqual({
      ok: true,
      value: { kind: "hire", suggestedRole: "Designer UI", reason: "Personne." },
    });
  });

  it.each([
    ["rôle vide", { kind: "hire", suggestedRole: " ", reason: "r" }, "suggestedRole"],
    [
      "rôle trop long",
      { kind: "hire", suggestedRole: "x".repeat(MAX_CEO_SUGGESTED_ROLE_LENGTH + 1), reason: "r" },
      "suggestedRole",
    ],
    ["justification vide", { kind: "hire", suggestedRole: "Designer", reason: "" }, "reason"],
  ] as const)("refuse : %s", (_name, decision, field) => {
    expect(validateCeoDecision(decision, [])).toMatchObject({
      ok: false,
      error: { code: "invalid", field },
    });
  });
});

describe("delegateCeoTask", () => {
  const ceoTask = taskFixture({
    id: "t",
    officeId: "office-ceo",
    agentId: "ceo",
    status: "todo",
    description: "Le bouton est cassé.",
  });

  it("déplace la tâche du bureau du CEO vers celui de l'agent, l'attribue et garde la trace", () => {
    const result = delegateCeoTask(ceoTask, agents, assign(), 9_000);
    expect(result).toMatchObject({
      ok: true,
      value: {
        officeId: "office-web",
        agentId: "camille",
        status: "todo",
        failure: null,
        attempt: null,
        description: "Le bouton est cassé.",
        updatedAt: 9_000,
        ceoDecision: {
          agentId: "camille",
          reason: "Elle connaît le front.",
          reformulatedPrompt: null,
          decidedAt: 9_000,
        },
      },
    });
  });

  it("conserve la consigne reformulée dans la décision sans écraser la description", () => {
    const result = delegateCeoTask(
      ceoTask,
      agents,
      assign({ reformulatedPrompt: "Corrige le bouton." }),
      9_000,
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        description: "Le bouton est cassé.",
        ceoDecision: { reformulatedPrompt: "Corrige le bouton." },
      },
    });
  });

  it("refuse une tâche qui n'est pas confiée au CEO", () => {
    const task = taskFixture({ id: "t", officeId: "office-web", agentId: "camille" });
    expect(delegateCeoTask(task, agents, assign({ agentId: "camille" }), 1)).toMatchObject({
      ok: false,
      error: { code: "task_not_with_ceo" },
    });
    const backlog = taskFixture({ officeId: "office-web", agentId: null, status: "backlog" });
    expect(delegateCeoTask(backlog, agents, assign(), 1)).toMatchObject({
      ok: false,
      error: { code: "task_not_with_ceo" },
    });
  });

  it("refuse une tâche du CEO qui n'est plus en attente", () => {
    for (const status of ["in_progress", "review", "done", "backlog"] as const) {
      const task = { ...ceoTask, status };
      expect(delegateCeoTask(task, agents, assign(), 1)).toMatchObject({
        ok: false,
        error: { code: "task_not_editable" },
      });
    }
  });

  it("refuse un agent inconnu, le CEO ou un agent sans bureau, sans toucher à la tâche", () => {
    expect(delegateCeoTask(ceoTask, agents, assign({ agentId: "ghost" }), 1)).toMatchObject({
      ok: false,
      error: { code: "unknown_reference" },
    });
    expect(delegateCeoTask(ceoTask, agents, assign({ agentId: "ceo" }), 1)).toMatchObject({
      ok: false,
      error: { code: "invalid" },
    });
    expect(delegateCeoTask(ceoTask, agents, assign({ agentId: "loose" }), 1)).toMatchObject({
      ok: false,
      error: { code: "agent_not_in_office" },
    });
  });

  it("refuse une entreprise sans CEO", () => {
    expect(delegateCeoTask(ceoTask, [camille], assign(), 1)).toMatchObject({
      ok: false,
      error: { code: "task_not_with_ceo" },
    });
  });

  it("rejouer la même décision est sans effet (même agent déjà confié, quel que soit l'avancement)", () => {
    const first = delegateCeoTask(ceoTask, agents, assign(), 9_000);
    if (!first.ok) throw new Error("refus inattendu");
    for (const status of ["todo", "in_progress", "review"] as const) {
      const task = { ...first.value, status };
      const again = delegateCeoTask(task, agents, assign({ reason: "Autre texte." }), 20_000);
      expect(again).toEqual({ ok: true, value: task });
    }
  });

  it("une autre décision sur une tâche déjà confiée est refusée", () => {
    const first = delegateCeoTask(ceoTask, agents, assign(), 9_000);
    if (!first.ok) throw new Error("refus inattendu");
    const other = agentFixture({ id: "bob", officeId: "office-api" });
    expect(
      delegateCeoTask(first.value, [...agents, other], assign({ agentId: "bob" }), 20_000),
    ).toMatchObject({ ok: false, error: { code: "task_not_with_ceo" } });
  });
});

describe("source de la décision (#88)", () => {
  const ceoTask = taskFixture({ id: "t", officeId: "office-ceo", agentId: "ceo", status: "todo" });

  it("par défaut la trace dit que le CEO a décidé", () => {
    expect(delegateCeoTask(ceoTask, agents, assign(), 9_000)).toMatchObject({
      ok: true,
      value: { ceoDecision: { source: "ceo" } },
    });
  });

  it("un choix de l'utilisateur est tracé avec la source « user »", () => {
    const result = delegateCeoTask(ceoTask, agents, { ...assign(), source: "user" }, 9_000);
    expect(result).toMatchObject({ ok: true, value: { ceoDecision: { source: "user" } } });
  });

  it("refuse une consigne reformulée quand l'utilisateur a choisi (seul le CEO reformule)", () => {
    const result = delegateCeoTask(
      ceoTask,
      agents,
      { ...assign({ reformulatedPrompt: "Fais autre chose." }), source: "user" },
      9_000,
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "reformulatedPrompt" },
    });
  });

  it("une consigne vide avec la source « user » reste acceptée", () => {
    const result = delegateCeoTask(
      ceoTask,
      agents,
      { ...assign({ reformulatedPrompt: "  " }), source: "user" },
      9_000,
    );
    expect(result).toMatchObject({ ok: true });
  });
});

describe("readCeoDecisionSource : traces enregistrées avant le champ source", () => {
  const stored = { reason: "Elle fait le front.", reformulatedPrompt: null };

  it("la source enregistrée est conservée", () => {
    expect(readCeoDecisionSource({ ...stored, source: "user" })).toBe("user");
    expect(readCeoDecisionSource({ ...stored, source: "ceo" })).toBe("ceo");
  });

  it("sans source : « ceo »", () => {
    expect(readCeoDecisionSource(stored)).toBe("ceo");
  });

  it("sans source, la justification du choix manuel sans consigne : « user »", () => {
    expect(readCeoDecisionSource({ reason: USER_CHOICE_REASON, reformulatedPrompt: null })).toBe(
      "user",
    );
  });

  it("sans source, la même justification avec une consigne reformulée : « ceo »", () => {
    expect(
      readCeoDecisionSource({ reason: USER_CHOICE_REASON, reformulatedPrompt: "Fais X." }),
    ).toBe("ceo");
  });
});
