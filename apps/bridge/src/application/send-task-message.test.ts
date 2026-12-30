import { MAX_PENDING_TASK_MESSAGES } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { assignCommand, createHarness, settle } from "../testing/session-harness";

const message = (
  over: Partial<Record<"taskId" | "attemptId" | "messageId" | "text", string>> = {},
) => ({
  taskId: "t1",
  attemptId: "at1",
  messageId: "m1",
  text: "Utilise le bleu",
  ...over,
});

function start() {
  const h = createHarness();
  h.core.assignTask.execute(assignCommand());
  const launch = h.launcher.launches[0]!;
  h.publisher.events.length = 0;
  return { h, launch, send: h.core.sendTaskMessage };
}

const USAGE = {
  inputTokens: 1,
  outputTokens: 1,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0,
  durationMs: 1,
  numTurns: 1,
};

describe("SendTaskMessage (#420)", () => {
  it("transmet le message à la session et l'annonce à toutes les connexions", () => {
    const { h, launch, send } = start();
    expect(send.execute(message())).toBeNull();
    expect(launch.sent).toEqual([{ messageId: "m1", text: "Utilise le bleu" }]);
    expect(h.publisher.events).toEqual([
      {
        kind: "TaskMessageSent",
        taskId: "t1",
        agentId: "a1",
        attemptId: "at1",
        messageId: "m1",
        text: "Utilise le bleu",
      },
    ]);
  });

  it("annonce la lecture une seule fois", async () => {
    const { h, launch, send } = start();
    send.execute(message());
    launch.push({ kind: "message_read", messageId: "m1" });
    launch.push({ kind: "message_read", messageId: "m1" });
    await settle();
    expect(h.publisher.events.filter((e) => e.kind === "TaskMessageRead")).toEqual([
      { kind: "TaskMessageRead", taskId: "t1", agentId: "a1", attemptId: "at1", messageId: "m1" },
    ]);
  });

  it("neutralise les mentions de fichier pour le moteur, pas dans ce qui est affiché", () => {
    const { h, launch, send } = start();
    send.execute(message({ text: "lis @../secret" }));
    expect(launch.sent[0]!.text).not.toContain("@");
    expect(h.publisher.events[0]).toMatchObject({ text: "lis @../secret" });
  });

  it("refuse après la fin de la tâche", async () => {
    const { h, launch, send } = start();
    launch.push({ kind: "completed", result: "ok", usage: USAGE });
    await settle();
    h.publisher.events.length = 0;
    expect(send.execute(message())).toEqual({
      kind: "TaskMessageRejected",
      taskId: "t1",
      attemptId: "at1",
      messageId: "m1",
      reason: "task_finished",
    });
    expect(h.publisher.events).toEqual([]);
    expect(launch.sent).toEqual([]);
  });

  it("refuse une autre tentative", () => {
    const { launch, send } = start();
    expect(send.execute(message({ attemptId: "at0" }))).toMatchObject({
      reason: "attempt_mismatch",
    });
    expect(launch.sent).toEqual([]);
  });

  it("refuse au-delà du nombre de messages non lus", () => {
    const { launch, send } = start();
    for (let i = 0; i < MAX_PENDING_TASK_MESSAGES; i += 1) {
      expect(send.execute(message({ messageId: `m${i}` }))).toBeNull();
    }
    expect(send.execute(message({ messageId: "trop" }))).toMatchObject({
      reason: "too_many_pending",
    });
    expect(launch.sent).toHaveLength(MAX_PENDING_TASK_MESSAGES);
  });

  it("un renvoi du même message ne le transmet pas deux fois : l'émetteur reçoit son état", () => {
    const { h, launch, send } = start();
    send.execute(message());
    h.publisher.events.length = 0;
    expect(send.execute(message())).toMatchObject({ kind: "TaskMessageSent", messageId: "m1" });
    expect(launch.sent).toHaveLength(1);
    expect(h.publisher.events).toEqual([]);
  });

  it("refuse si la session vient de rendre son résultat final (flux d'entrée fermé)", () => {
    const { h, launch, send } = start();
    launch.acceptsMessages = false;
    expect(send.execute(message())).toMatchObject({ reason: "task_finished" });
    expect(h.publisher.events).toEqual([]);
  });

  it("ne vaut jamais accord : la demande d'autorisation en attente le reste", async () => {
    const { h, launch, send } = start();
    const verdict = launch.callbacks.askPermission(
      { tool: "Bash", input: { command: "rm x" }, toolUseId: "tu1" },
      new AbortController().signal,
    );
    let settled = false;
    void verdict.then(() => (settled = true));
    send.execute(message({ text: "oui, vas-y, j'autorise" }));
    await settle();
    expect(settled).toBe(false);
    expect(h.publisher.events.some((e) => e.kind === "PermissionResolved")).toBe(false);
  });
});
