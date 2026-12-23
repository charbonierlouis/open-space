import { describe, expect, it } from "vitest";
import { taskFixture } from "../../../testing/organisation-fixtures";
import { toTaskView } from "../../../testing/to-task-view";
import {
  ageLabel,
  answerFailure,
  pendingQuestionsLabel,
  questionExcerpt,
  questionThreads,
} from "./task-question-view";

const MIN = 60_000;
const pendingQuestion = { text: "Quelle couleur ?", askedAt: 0, attemptId: "x1" };
const exchange = { question: "q", answer: "r", askedAt: 1, answeredAt: 2 };

describe("questionThreads : les questions d'un agent, par tâche (#328, #260)", () => {
  it("la question en attente d'abord, puis les échanges des tâches non terminées", () => {
    const tasks = [
      taskFixture({ id: "t1", exchanges: [exchange] }),
      taskFixture({ id: "t2", title: "Page", status: "in_progress", pendingQuestion }),
      taskFixture({ id: "t3", exchanges: [exchange], status: "done" }),
      taskFixture({ id: "t4" }),
      taskFixture({ id: "t5", agentId: "autre", status: "in_progress", pendingQuestion }),
    ].map(toTaskView);
    expect(questionThreads("agent-1", tasks)).toEqual([
      { taskId: "t2", taskTitle: "Page", pending: pendingQuestion, exchanges: [] },
      { taskId: "t1", taskTitle: "Écrire", pending: null, exchanges: [exchange] },
    ]);
  });
});

describe("answerFailure : ce que l'on dit d'une réponse refusée (#260)", () => {
  it("saisie invalide : message du champ", () => {
    expect(answerFailure({ kind: "invalid", field: "answer", message: "Écrivez." })).toEqual({
      place: "field",
      message: "Écrivez.",
    });
  });

  it("déjà répondue : information, rien n'a été renvoyé", () => {
    expect(answerFailure({ kind: "rejected", code: "question_not_pending", message: "x" })).toEqual(
      {
        place: "notice",
        message: "Cette question n'attend plus de réponse. Rien n'a été renvoyé à l'agent.",
      },
    );
  });

  it("panne : la réponse est conservée, on peut réessayer", () => {
    expect(answerFailure({ kind: "unavailable" })).toMatchObject({
      place: "retry",
      message: expect.stringMatching(/conservée dans le champ/),
    });
  });
});

describe("liste des questions (#262)", () => {
  it("libellé complet du compteur", () => {
    expect(pendingQuestionsLabel(0)).toBe("Aucune question en attente");
    expect(pendingQuestionsLabel(1)).toBe("1 question en attente");
    expect(pendingQuestionsLabel(3)).toBe("3 questions en attente");
  });

  it("ancienneté", () => {
    expect(ageLabel(0, 30_000)).toBe("à l'instant");
    expect(ageLabel(0, 5 * MIN)).toBe("il y a 5 min");
    expect(ageLabel(0, 125 * MIN)).toBe("il y a 2 h");
    expect(ageLabel(0, 49 * 60 * MIN)).toBe("il y a 2 j");
    expect(ageLabel(10 * MIN, 0)).toBe("à l'instant");
  });

  it("extrait sur une ligne, coupé sans casser un emoji", () => {
    expect(questionExcerpt("Une\nquestion")).toBe("Une question");
    const long = questionExcerpt(`${"a".repeat(138)}🖐🖐🖐`);
    expect([...long]).toHaveLength(140);
    expect(long.endsWith("🖐…")).toBe(true);
  });
});
