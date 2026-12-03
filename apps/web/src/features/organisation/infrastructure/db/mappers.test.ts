import { describe, expect, it } from "vitest";
import { USER_CHOICE_REASON } from "../../domain/ceo-decision";
import { fromOffice, fromTask, toOffice, toTask } from "./mappers";

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "standard",
  name: "Studio",
  workingDirectory: "apps/web",
  seats: 4,
  slotX: 1,
  slotY: -2,
  ambiance: "garden",
  createdAt: new Date(10),
  updatedAt: new Date(20),
};

describe("toOffice (ligne → entité)", () => {
  it("lit l'emplacement et l'ambiance", () => {
    expect(toOffice(row)).toMatchObject({ slot: { x: 1, y: -2 }, ambiance: "garden" });
  });

  it("échoue explicitement sur une ambiance inconnue en base (pas de cast silencieux)", () => {
    expect(() => toOffice({ ...row, ambiance: "marbre" })).toThrow(/ambiance.*marbre/i);
  });
});

describe("type du bureau (ligne ⇄ entité)", () => {
  it("lit le type et l'écrit tel quel", () => {
    expect(toOffice(row).kind).toBe("standard");
    const ceo = toOffice({ ...row, kind: "ceo" });
    expect(ceo.kind).toBe("ceo");
    expect(fromOffice(ceo).kind).toBe("ceo");
  });

  it("échoue explicitement sur un type inconnu en base", () => {
    expect(() => toOffice({ ...row, kind: "chef" })).toThrow(/bureau.*chef/i);
  });
});

const taskRow = {
  id: "22222222-2222-4222-8222-222222222222",
  title: "Écrire",
  description: "",
  status: "todo",
  officeId: row.id,
  agentId: null,
  result: null,
  resultTruncated: false,
  failure: null,
  usage: null,
  attemptId: null,
  attemptClaimedAt: null,
  feedback: null,
  reviewedResult: null,
  reviewedResultTruncated: false,
  ceoDecision: null,
  createdAt: new Date(10),
  updatedAt: new Date(20),
};

describe("tâche : décision du CEO (ligne ⇄ entité)", () => {
  const ceoDecision = {
    agentId: "agent-1",
    reason: "Elle connaît le front.",
    reformulatedPrompt: "Corrige le bouton.",
    source: "ceo" as const,
    decidedAt: 30,
  };

  it("lit et écrit la décision (null quand la tâche n'est pas passée par le CEO)", () => {
    expect(toTask(taskRow)).toMatchObject({ ceoDecision: null });
    const task = toTask({ ...taskRow, ceoDecision });
    expect(task.ceoDecision).toEqual(ceoDecision);
    expect(fromTask(task)).toMatchObject({ ceoDecision });
    expect(fromTask({ ...task, ceoDecision: null })).toMatchObject({ ceoDecision: null });
  });

  it("une trace enregistrée sans source est lue « ceo », ou « user » si c'est le choix manuel sans consigne", () => {
    const { source: _source, ...legacy } = ceoDecision;
    expect(toTask({ ...taskRow, ceoDecision: legacy as never }).ceoDecision).toMatchObject({
      source: "ceo",
    });
    const manual = { ...legacy, reason: USER_CHOICE_REASON, reformulatedPrompt: null };
    expect(toTask({ ...taskRow, ceoDecision: manual as never }).ceoDecision).toMatchObject({
      source: "user",
    });
    const masked = { ...manual, reformulatedPrompt: "Fais X." };
    expect(toTask({ ...taskRow, ceoDecision: masked as never }).ceoDecision).toMatchObject({
      source: "ceo",
    });
  });
});

describe("tâche : retour de relecture et backlog (ligne ⇄ entité)", () => {
  it("lit et écrit le retour de relecture (null quand il n'y en a pas)", () => {
    expect(toTask(taskRow)).toMatchObject({ feedback: null });
    const task = toTask({ ...taskRow, feedback: "Reprends" });
    expect(task.feedback).toBe("Reprends");
    expect(fromTask(task)).toMatchObject({ feedback: "Reprends" });
    expect(fromTask({ ...task, feedback: null })).toMatchObject({ feedback: null });
  });

  it("lit et écrit le résultat relu (et sa troncature)", () => {
    expect(toTask(taskRow)).toMatchObject({ reviewedResult: null, reviewedResultTruncated: false });
    const task = toTask({ ...taskRow, reviewedResult: "avant", reviewedResultTruncated: true });
    expect(task).toMatchObject({ reviewedResult: "avant", reviewedResultTruncated: true });
    expect(fromTask(task)).toMatchObject({
      reviewedResult: "avant",
      reviewedResultTruncated: true,
    });
    expect(
      fromTask({ ...task, reviewedResult: null, reviewedResultTruncated: false }),
    ).toMatchObject({
      reviewedResult: null,
      reviewedResultTruncated: false,
    });
  });

  it("lit le statut backlog", () => {
    expect(toTask({ ...taskRow, status: "backlog" })).toMatchObject({ status: "backlog" });
  });
});

describe("tâche : tentative (ligne ⇄ entité)", () => {
  it("lit l'absence de tentative", () => {
    expect(toTask(taskRow)).toMatchObject({ attempt: null });
  });

  it("lit la tentative (identifiant et date en ms)", () => {
    const attemptId = "33333333-3333-4333-8333-333333333333";
    expect(toTask({ ...taskRow, attemptId, attemptClaimedAt: new Date(77) })).toMatchObject({
      attempt: { id: attemptId, claimedAt: 77 },
    });
  });

  it("écrit les colonnes de la tentative, et aucune colonne `attempt`", () => {
    const task = toTask({ ...taskRow, attemptId: "att", attemptClaimedAt: new Date(77) });
    const written = fromTask(task);
    expect(written).toMatchObject({ attemptId: "att", attemptClaimedAt: new Date(77) });
    expect(written).not.toHaveProperty("attempt");
    expect(fromTask({ ...task, attempt: null })).toMatchObject({
      attemptId: null,
      attemptClaimedAt: null,
    });
  });

  it("échoue explicitement si seule l'une des deux colonnes est renseignée", () => {
    expect(() => toTask({ ...taskRow, attemptId: "att" })).toThrow(/tentative/i);
    expect(() => toTask({ ...taskRow, attemptClaimedAt: new Date(1) })).toThrow(/tentative/i);
  });
});
