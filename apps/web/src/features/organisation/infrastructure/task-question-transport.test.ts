import { describe, expect, it } from "vitest";
import { taskFixture } from "../../../testing/organisation-fixtures";
import { toTaskView } from "../../../testing/to-task-view";
import { toExecutionNotice } from "./bridge-task-execution-link";
import { HttpOrganisationApi, toTask } from "./http-organisation-api";

const ref = { taskId: "t1", agentId: "a1", attemptId: "x1" };
const wire = { type: "task.question", ...ref, question: "Quelle base ?" };

/** API branchée sur une seule réponse ; retient les requêtes envoyées. */
function api(status: number, body: unknown) {
  const calls: { url: string; init?: RequestInit | undefined }[] = [];
  const client = new HttpOrganisationApi(async (url, init) => {
    calls.push({ url, init });
    return Response.json(body, { status });
  });
  return { client, calls };
}

describe("question d'un agent : transport côté navigateur (#327, #260, #262)", () => {
  it("lit task.question en direct et dans le rejeu du snapshot", () => {
    const event = { type: "question", ...ref, question: "Quelle base ?" };
    expect(toExecutionNotice(wire)).toEqual(event);
    expect(
      toExecutionNotice({ type: "bridge.snapshot", capacity: 2, running: [], finished: [wire] }),
    ).toMatchObject({ finished: [event] });
  });

  it("écarte une question illisible", () => {
    expect(toExecutionNotice({ ...wire, question: 3 })).toBeNull();
    expect(toExecutionNotice({ ...wire, attemptId: undefined })).toBeNull();
  });

  it("relaie l'événement sous la forme du protocole", async () => {
    const { client, calls } = api(200, { outcome: "applied" });
    await client.relayLifecycleEvent({ type: "question", ...ref, question: "Quelle base ?" });
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual(wire);
  });

  it("relit la question et les échanges d'une tâche ; absents (serveur plus ancien) : aucun", () => {
    const task = taskFixture({
      status: "in_progress",
      pendingQuestion: { text: "Quoi ?", askedAt: 3, attemptId: "x1" },
      exchanges: [{ question: "q", answer: "r", askedAt: 1, answeredAt: 2 }],
    });
    const dto = toTaskView(task);
    expect(toTask(dto)).toMatchObject({
      pendingQuestion: task.pendingQuestion,
      exchanges: task.exchanges,
    });
    const old: Record<string, unknown> = { ...dto };
    delete old.pendingQuestion;
    delete old.exchanges;
    expect(toTask(old)).toMatchObject({ pendingQuestion: null, exchanges: [] });
    expect(toTask({ ...dto, pendingQuestion: { text: 3 } })).toBeNull();
    expect(toTask({ ...dto, exchanges: [{ question: "q" }] })).toBeNull();
  });

  it("envoie la réponse avec la question visée, et rend le refus du serveur", async () => {
    const { client, calls } = api(409, {
      error: { code: "question_not_pending", message: "Déjà répondue." },
    });
    expect(await client.answerQuestion("t1", { attemptId: "x1", answer: "Oui" })).toEqual({
      ok: false,
      error: { kind: "rejected", code: "question_not_pending", message: "Déjà répondue." },
    });
    expect(calls[0]?.url).toBe("/api/tasks/t1/answer");
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({ attemptId: "x1", answer: "Oui" });
  });

  it("lit la liste des questions ; une forme inconnue vaut une panne", async () => {
    const question = {
      taskId: "t1",
      taskTitle: "Écrire",
      agentId: "a1",
      agentName: "Ada",
      question: "Quoi ?",
      askedAt: 3,
    };
    expect(await api(200, { questions: [question] }).client.listPendingQuestions()).toEqual({
      ok: true,
      value: [question],
    });
    expect(
      await api(200, {
        questions: [{ ...question, askedAt: "hier" }],
      }).client.listPendingQuestions(),
    ).toMatchObject({ ok: false, error: { kind: "unavailable" } });
  });
});
