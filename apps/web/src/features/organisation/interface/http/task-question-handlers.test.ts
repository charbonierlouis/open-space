import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../../testing/fake-clock";
import {
  agentFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import { answerTaskQuestion, getTask, listPendingQuestions, relayBridgeEvent } from "./handlers";
import { createHttpWorld } from "./testing/http-world";

const OFFICE = "10000000-0000-4000-8000-000000000001";
const AGENT = "10000000-0000-4000-8000-000000000002";
const TASK = "10000000-0000-4000-8000-000000000003";
const ATTEMPT = "30000000-0000-4000-8000-000000000001";

const request = (path: string, body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function setup() {
  const world = createHttpWorld({ clock: new FakeClock(5_000) });
  await world.uowFor().run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE }));
    await tx.agents.save(agentFixture({ id: AGENT, officeId: OFFICE }));
    await tx.tasks.save(
      taskFixture({
        id: TASK,
        officeId: OFFICE,
        agentId: AGENT,
        status: "in_progress",
        attempt: { id: ATTEMPT, claimedAt: 4_000 },
      }),
    );
  });
  const { deps } = world;
  const relay = (question: unknown = "Quelle base ?") =>
    relayBridgeEvent(
      request("/api/bridge-events", {
        type: "task.question",
        taskId: TASK,
        agentId: AGENT,
        attemptId: ATTEMPT,
        question,
      }),
      deps,
    );
  const answer = (body: unknown, taskId = TASK) =>
    answerTaskQuestion(request(`/api/tasks/${taskId}/answer`, body), deps, { taskId });
  const task = async () =>
    (await (await getTask(request(`/api/tasks/${TASK}`), deps, { taskId: TASK })).json()).task;
  return { deps, relay, answer, task };
}

describe("question d'un agent par HTTP (#327, #260, #262)", () => {
  it("le relais enregistre la question, exposée avec la tâche ; le rejeu est ignoré", async () => {
    const { relay, task } = await setup();
    expect(await (await relay()).json()).toEqual({ outcome: "applied" });
    expect(await (await relay()).json()).toEqual({ outcome: "ignored" });
    expect(await task()).toMatchObject({
      status: "in_progress",
      pendingQuestion: { text: "Quelle base ?", askedAt: 5_000, attemptId: ATTEMPT },
      exchanges: [],
    });
  });

  it("une question vide, trop longue ou mal typée est refusée, sans rien écrire", async () => {
    const { relay, task } = await setup();
    expect((await relay(" ")).status).toBe(422);
    expect((await relay("x".repeat(1001))).status).toBe(422);
    expect((await relay(3)).status).toBe(400);
    expect((await task()).pendingQuestion).toBeNull();
  });

  it("POST /answer : 200 et tâche à faire, puis 409 à la seconde réponse", async () => {
    const { relay, answer } = await setup();
    await relay();
    const body = { attemptId: ATTEMPT, answer: "Postgres." };
    const first = await answer(body);
    expect(first.status).toBe(200);
    expect((await first.json()).task).toMatchObject({
      status: "todo",
      pendingQuestion: null,
      exchanges: [{ question: "Quelle base ?", answer: "Postgres." }],
    });
    const second = await answer(body);
    expect(second.status).toBe(409);
    expect((await second.json()).error.code).toBe("question_not_pending");
  });

  it("réponse vide : 422 sur le champ ; corps incomplet : 400 ; tâche inconnue : 404", async () => {
    const { relay, answer } = await setup();
    await relay();
    const empty = await answer({ attemptId: ATTEMPT, answer: "  " });
    expect(empty.status).toBe(422);
    expect((await empty.json()).error.field).toBe("answer");
    expect((await answer({ answer: "x" })).status).toBe(400);
    expect((await answer({ attemptId: ATTEMPT, answer: "x" }, AGENT)).status).toBe(404);
  });

  it("GET /pending-questions : agent, tâche, question et date", async () => {
    const { deps, relay } = await setup();
    const list = async () =>
      (await listPendingQuestions(request("/api/tasks/pending-questions"), deps)).json();
    expect(await list()).toEqual({ questions: [] });
    await relay();
    expect(await list()).toEqual({
      questions: [
        {
          taskId: TASK,
          taskTitle: "Écrire",
          agentId: AGENT,
          agentName: "Ada",
          question: "Quelle base ?",
          askedAt: 5_000,
        },
      ],
    });
  });
});
