import { describe, expect, it, vi } from "vitest";
import { ASK_USER_TOOL_NAME } from "../domain/sessions/agent-question";
import type { FakeLaunch } from "../testing/fake-agent-session-launcher";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { assignCommand, createHarness } from "../testing/session-harness";

function start(over: { canAskUser?: boolean; stepKind?: "work" | "check" } = { canAskUser: true }) {
  const h = createHarness();
  h.core.assignTask.execute(assignCommand(over));
  return { h, launch: h.launcher.launches[0]! as FakeLaunch };
}

const QUESTION = { question: "Postgres ou SQLite ?" };

describe("AssignTask : question de l'agent à l'utilisateur (#326)", () => {
  it("l'outil n'est offert que si l'app sait traiter la question", () => {
    expect(start({}).launch.callbacks.askUser).toBeUndefined();
    expect(start().launch.callbacks.askUser).toBeTypeOf("function");
    expect(start({ canAskUser: true, stepKind: "check" }).launch.callbacks.askUser).toBeTypeOf(
      "function",
    );
  });

  it("une question valide termine la tentative : une seule fin, agent au repos, session arrêtée", async () => {
    const { h, launch } = start();
    expect(launch.callbacks.askUser!(QUESTION)).toEqual({ accepted: true });

    expect(h.publisher.ofKind("TaskQuestionAsked")).toEqual([
      {
        kind: "TaskQuestionAsked",
        taskId: "t1",
        agentId: "a1",
        attemptId: "at1",
        question: "Postgres ou SQLite ?",
      },
    ]);
    expect(h.publisher.labels().slice(-2)).toEqual(["TaskQuestionAsked", "activity:idle"]);
    expect(launch.signal.aborted).toBe(true);
    // La boucle n'est pas encore arrêtée : l'agent compte comme « en arrêt », pas comme actif.
    expect([h.core.activeCount, h.core.stoppingCount]).toEqual([0, 1]);
    launch.push({ kind: "failed", reason: "execution_error", message: "aborted" });
    await vi.waitFor(() => expect(h.core.runningCount).toBe(0));
    expect(h.core.stoppingCount).toBe(0);
    expect(h.publisher.ofKind("TaskFailed")).toEqual([]);
    expect(h.publisher.ofKind("TaskCompleted")).toEqual([]);
  });

  it("une question vide est refusée avec un message : la tentative continue", () => {
    const { h, launch } = start();
    expect(launch.callbacks.askUser!({ question: " " })).toMatchObject({
      accepted: false,
      message: expect.any(String),
    });
    expect(h.publisher.ofKind("TaskQuestionAsked")).toEqual([]);
    expect(launch.signal.aborted).toBe(false);
    expect(h.core.activeCount).toBe(1);
  });

  it("une seconde question après la fin est refusée, sans second événement", () => {
    const { h, launch } = start();
    launch.callbacks.askUser!(QUESTION);
    expect(launch.callbacks.askUser!(QUESTION)).toMatchObject({ accepted: false });
    expect(h.publisher.ofKind("TaskQuestionAsked")).toHaveLength(1);
  });

  it("la question est rejouée à une connexion tardive", () => {
    const { h, launch } = start();
    launch.callbacks.askUser!(QUESTION);
    const to = new RecordingEventPublisher();
    h.core.snapshotSessions.execute(to);
    expect(to.ofKind("SessionsSnapshot")[0]).toMatchObject({
      running: [],
      finished: [{ kind: "TaskQuestionAsked", question: "Postgres ou SQLite ?" }],
    });
  });

  it("l'outil s'exécute sans demande d'autorisation, seulement s'il est offert", async () => {
    const call = { tool: ASK_USER_TOOL_NAME, input: QUESTION };
    expect(await start().launch.callbacks.guard(call)).toEqual({ decision: "none" });
    expect(await start({}).launch.callbacks.guard(call)).not.toEqual({ decision: "none" });
  });
});
