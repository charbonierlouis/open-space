import { MAX_CEO_PROPOSAL_TITLE_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { chatContext } from "../../../testing/ceo-chat-fixtures";
import { validateCeoRoutineProposal } from "./ceo-routine-proposal";

const valid = {
  title: "Rapport du lundi",
  description: "Résumer les tâches terminées.",
  officeId: "o1",
  agentId: "a1",
  schedule: { kind: "weekly", days: [1], time: { hour: 9, minute: 0 } },
  reason: "Ada suit déjà le sujet.",
};
const context = chatContext();
const refused = (raw: unknown) => {
  const verdict = validateCeoRoutineProposal(raw, context);
  expect(verdict.ok).toBe(false);
  return verdict.ok ? "" : verdict.message;
};
const withSchedule = (schedule: unknown) => refused({ ...valid, schedule });

describe("validateCeoRoutineProposal", () => {
  it("accepte une proposition conforme, avec le fuseau du contexte", () => {
    expect(validateCeoRoutineProposal(valid, context)).toEqual({
      ok: true,
      proposal: { ...valid, kind: "routine", timeZone: "Europe/Paris" },
    });
  });

  it("ignore un fuseau fourni par le modèle", () => {
    const verdict = validateCeoRoutineProposal({ ...valid, timeZone: "Pacific/Auckland" }, context);
    expect(verdict).toMatchObject({ ok: true, proposal: { timeZone: "Europe/Paris" } });
  });

  it("retire les champs superflus et la description vide", () => {
    const verdict = validateCeoRoutineProposal({ ...valid, description: " ", extra: 1 }, context);
    expect(verdict.ok && verdict.proposal).not.toHaveProperty("description");
    expect(verdict.ok && verdict.proposal).not.toHaveProperty("extra");
  });

  it("dédoublonne et trie les jours d'un planning hebdomadaire", () => {
    const verdict = validateCeoRoutineProposal(
      { ...valid, schedule: { kind: "weekly", days: [5, 1, 5], time: { hour: 9, minute: 0 } } },
      context,
    );
    expect(verdict.ok && verdict.proposal.schedule).toEqual({
      kind: "weekly",
      days: [1, 5],
      time: { hour: 9, minute: 0 },
    });
  });

  it("accepte les plannings quotidien et mensuel", () => {
    const time = { hour: 23, minute: 59 };
    expect(
      validateCeoRoutineProposal({ ...valid, schedule: { kind: "daily", time } }, context).ok,
    ).toBe(true);
    expect(
      validateCeoRoutineProposal(
        { ...valid, schedule: { kind: "monthly", dayOfMonth: 31, time } },
        context,
      ).ok,
    ).toBe(true);
  });

  it("refuse un agent inconnu, sans recopier la valeur", () => {
    const message = refused({ ...valid, agentId: "secret-xyz" });
    expect(message).toMatch(/équipe/);
    expect(message).not.toContain("secret-xyz");
  });

  it("refuse un bureau qui n'est pas celui de l'agent", () => {
    expect(refused({ ...valid, officeId: "o2" })).toMatch(/bureau/);
  });

  it("refuse un bureau inexistant", () => {
    const ctx = chatContext({ offices: [{ officeId: "o2", name: "Labo", project: "" }] });
    const verdict = validateCeoRoutineProposal(valid, ctx);
    expect(verdict.ok).toBe(false);
  });

  it("refuse un titre vide ou trop long, une raison absente", () => {
    expect(refused({ ...valid, title: "  " })).toMatch(/titre/);
    expect(refused({ ...valid, title: "x".repeat(MAX_CEO_PROPOSAL_TITLE_LENGTH + 1) })).toMatch(
      /titre/,
    );
    expect(refused({ ...valid, reason: undefined })).toMatch(/raison/);
  });

  it.each([
    ["non objet", "lundi"],
    ["sorte inconnue", { kind: "cron", time: { hour: 9, minute: 0 } }],
    ["heure 24", { kind: "daily", time: { hour: 24, minute: 0 } }],
    ["minute 60", { kind: "daily", time: { hour: 9, minute: 60 } }],
    ["heure non entière", { kind: "daily", time: { hour: 9.5, minute: 0 } }],
    ["heure absente", { kind: "daily" }],
    ["jours vides", { kind: "weekly", days: [], time: { hour: 9, minute: 0 } }],
    ["jour 7", { kind: "weekly", days: [7], time: { hour: 9, minute: 0 } }],
    [
      "trop de jours",
      { kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6, 0], time: { hour: 9, minute: 0 } },
    ],
    ["jours non tableau", { kind: "weekly", days: 1, time: { hour: 9, minute: 0 } }],
    ["jour du mois 0", { kind: "monthly", dayOfMonth: 0, time: { hour: 9, minute: 0 } }],
    ["jour du mois 32", { kind: "monthly", dayOfMonth: 32, time: { hour: 9, minute: 0 } }],
  ])("refuse un planning hors bornes : %s", (_name, schedule) => {
    expect(withSchedule(schedule)).toMatch(/planning/);
  });

  it("refuse ce qui n'est pas un objet", () => {
    expect(refused(null)).toMatch(/objet/);
    expect(refused([])).toMatch(/objet/);
  });

  it("ne recopie jamais une valeur de planning fournie", () => {
    expect(withSchedule({ kind: "SECRET-KIND", time: { hour: 9, minute: 0 } })).not.toContain(
      "SECRET-KIND",
    );
  });
});
