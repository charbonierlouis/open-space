import {
  MAX_AGENT_ACTION_INPUT_BYTES,
  MAX_AGENT_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_TITLE_LENGTH,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { validateAgentTaskCreation } from "./agent-task-creation";
import { organisationContext } from "../../testing/organisation-fixtures";

const context = organisationContext();

const refused = (raw: unknown) => {
  const result = validateAgentTaskCreation(raw, context);
  if (result.ok) throw new Error("refus attendu");
  return result.message;
};

describe("validateAgentTaskCreation", () => {
  it("accepte un titre seul (Backlog) et ne garde que les champs connus", () => {
    expect(validateAgentTaskCreation({ title: "Écrire la doc", extra: 1 }, context)).toEqual({
      ok: true,
      action: { kind: "create_task", title: "Écrire la doc" },
    });
  });

  it("accepte un agent de l'équipe avec description ; titre rogné, description vide retirée", () => {
    expect(
      validateAgentTaskCreation({ title: "  Revue  ", description: "  ", agentId: "a2" }, context),
    ).toEqual({ ok: true, action: { kind: "create_task", title: "Revue", agentId: "a2" } });
    expect(
      validateAgentTaskCreation({ title: "T", description: "Détails\nsur deux lignes" }, context),
    ).toEqual({
      ok: true,
      action: { kind: "create_task", title: "T", description: "Détails\nsur deux lignes" },
    });
  });

  it("sans agent, accepte un bureau de l'organisation", () => {
    expect(validateAgentTaskCreation({ title: "T", officeId: "o1" }, context)).toEqual({
      ok: true,
      action: { kind: "create_task", title: "T", officeId: "o1" },
    });
  });

  it("avec agent, un officeId fourni doit être celui de l'agent cible", () => {
    expect(
      validateAgentTaskCreation({ title: "T", agentId: "a2", officeId: "o2" }, context),
    ).toEqual({
      ok: true,
      action: { kind: "create_task", title: "T", agentId: "a2", officeId: "o2" },
    });
    expect(refused({ title: "T", agentId: "a2", officeId: "o1" })).toMatch(/bureau/);
  });

  it("refuse un agent hors de l'équipe, un bureau inconnu, des identifiants mal formés", () => {
    expect(refused({ title: "T", agentId: "ceo" })).toMatch(/équipe/);
    expect(refused({ title: "T", officeId: "inconnu" })).toMatch(/bureau/);
    expect(refused({ title: "T", agentId: "" })).toMatch(/agent/);
    expect(refused({ title: "T", agentId: 3 })).toMatch(/agent/);
    expect(refused({ title: "T", officeId: 3 })).toMatch(/bureau/);
  });

  it("refuse un titre absent, vide, non textuel ou trop long (jamais tronqué)", () => {
    expect(refused({})).toMatch(/titre/);
    expect(refused({ title: "   " })).toMatch(/titre/);
    expect(refused({ title: 3 })).toMatch(/titre/);
    expect(refused({ title: "x".repeat(MAX_TASK_TITLE_LENGTH + 1) })).toMatch(/titre/);
    expect(
      validateAgentTaskCreation({ title: "x".repeat(MAX_TASK_TITLE_LENGTH) }, context).ok,
    ).toBe(true);
  });

  it("neutralise les caractères de contrôle ; le titre reste sur une ligne", () => {
    const result = validateAgentTaskCreation(
      { title: "A\nB\u202eC", description: "x\ny\u0000" },
      context,
    );
    expect(result).toEqual({
      ok: true,
      action: {
        kind: "create_task",
        title: "A[U+000A]B[U+202E]C",
        description: "x\ny[U+0000]",
      },
    });
  });

  it("refuse une description non textuelle ou trop longue", () => {
    expect(refused({ title: "T", description: 3 })).toMatch(/description/);
    expect(
      refused({ title: "T", description: "x".repeat(MAX_AGENT_TASK_DESCRIPTION_LENGTH + 1) }),
    ).toMatch(/description/);
  });

  it("refuse tout ce qui n'est pas un objet, et une entrée de plus de 16 Kio", () => {
    expect(refused(null)).toMatch(/objet/);
    expect(refused("titre")).toMatch(/objet/);
    expect(refused([{ title: "T" }])).toMatch(/objet/);
    expect(
      refused({ title: "T", description: "é".repeat(MAX_AGENT_ACTION_INPUT_BYTES / 2) }),
    ).toMatch(/volumineuse/);
  });

  it("un message de refus ne reprend jamais la valeur fournie", () => {
    expect(refused({ title: "T", agentId: "secret-123" })).not.toContain("secret-123");
  });
});
