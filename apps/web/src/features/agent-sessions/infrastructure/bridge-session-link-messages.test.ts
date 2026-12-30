import { describe, expect, it } from "vitest";
import { toChannelMessage, toSessionEvent } from "./bridge-session-link";

const base = { type: "task.message_status", taskId: "t1", attemptId: "at1", messageId: "m1" };

describe("messages à un agent : protocole", () => {
  it("traduit la commande en task.message", () => {
    expect(
      toChannelMessage({
        type: "SendTaskMessage",
        taskId: "t1",
        attemptId: "at1",
        messageId: "m1",
        text: "Bonjour",
      }),
    ).toEqual({
      type: "task.message",
      taskId: "t1",
      attemptId: "at1",
      messageId: "m1",
      text: "Bonjour",
    });
  });

  it("traduit envoyé, reçu et refusé", () => {
    expect(toSessionEvent({ ...base, status: "sent", agentId: "a1", text: "Bonjour" })).toEqual({
      type: "task_message",
      status: "sent",
      agentId: "a1",
      taskId: "t1",
      messageId: "m1",
      text: "Bonjour",
    });
    expect(toSessionEvent({ ...base, status: "read", agentId: "a1" })).toMatchObject({
      status: "read",
      agentId: "a1",
    });
    expect(toSessionEvent({ ...base, status: "rejected", reason: "too_many_pending" })).toEqual({
      type: "task_message",
      status: "rejected",
      taskId: "t1",
      messageId: "m1",
      reason: "too_many_pending",
    });
  });

  it.each([
    { status: "sent", agentId: "a1" },
    { status: "sent", text: "x" },
    { status: "read" },
    { status: "rejected", reason: "inconnu" },
    { status: "autre", agentId: "a1" },
    { status: "read", agentId: "a1", messageId: "" },
  ])("ignore un message mal formé %o", (fields) => {
    expect(toSessionEvent({ ...base, ...fields })).toBeNull();
  });
});

describe("tentative en cours", () => {
  it("la lit au démarrage et dans l'instantané", () => {
    expect(
      toSessionEvent({ type: "task.started", taskId: "t1", agentId: "a1", attemptId: "at1" }),
    ).toEqual({ type: "task_started", taskId: "t1", attemptId: "at1" });
    const running = [{ agentId: "a1", taskId: "t1", attemptId: "at1", activity: "thinking" }];
    expect(toSessionEvent({ type: "bridge.snapshot", capacity: 2, running })).toMatchObject({
      snapshot: { running: [{ taskId: "t1", attemptId: "at1" }] },
    });
  });

  it("ignore un démarrage sans tentative", () => {
    expect(toSessionEvent({ type: "task.started", taskId: "t1" })).toBeNull();
  });
});
