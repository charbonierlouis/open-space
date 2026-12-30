import { MAX_TASK_MESSAGE_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { applyToJournals, type JournalBoard } from "./activity-journal";
import type { SessionEvent } from "./session-events";

const sending: SessionEvent = {
  type: "task_message",
  status: "sending",
  agentId: "a1",
  taskId: "t1",
  messageId: "m1",
  text: "Utilise le bleu",
};
const sent: SessionEvent = { ...sending, status: "sent" };
const read: SessionEvent = {
  type: "task_message",
  status: "read",
  agentId: "a1",
  taskId: "t1",
  messageId: "m1",
};
const rejected: SessionEvent = {
  type: "task_message",
  status: "rejected",
  taskId: "t1",
  messageId: "m1",
  reason: "task_finished",
};
const started: SessionEvent = {
  type: "status",
  agentId: "a1",
  activity: "thinking",
  taskId: "t1",
};
const finished: SessionEvent = {
  type: "task_finished",
  agentId: "a1",
  taskId: "t1",
  outcome: "completed",
};

const run = (events: SessionEvent[], from: JournalBoard = {}): JournalBoard =>
  events.reduce((board, event, i) => applyToJournals(board, event, 1000 + i), from);
const messages = (board: JournalBoard) =>
  (board["a1"]?.entries ?? []).filter((entry) => entry.kind === "user_message");

describe("applyToJournals : messages à l'agent", () => {
  it("note le message dès l'envoi puis suit son état, sans doublon", () => {
    const first = run([started, sending]);
    expect(messages(first)).toMatchObject([{ text: "Utilise le bleu", delivery: "sending" }]);
    expect(messages(run([sent], first))).toMatchObject([{ delivery: "sent" }]);
    expect(messages(run([sent, read], first))).toMatchObject([{ delivery: "read" }]);
  });

  it("un « envoyé » en retard ne fait pas revenir en arrière un message reçu", () => {
    expect(messages(run([started, sending, read, sent]))).toMatchObject([{ delivery: "read" }]);
  });

  it("note le refus et son motif sur le message", () => {
    expect(messages(run([started, sending, rejected]))).toMatchObject([
      { delivery: "rejected", rejection: "task_finished" },
    ]);
  });

  it("montre le message envoyé depuis un autre onglet", () => {
    expect(messages(run([started, sent]))).toMatchObject([{ delivery: "sent" }]);
  });

  it("garde un long message entier (pas la coupe des textes du modèle)", () => {
    const text = "a".repeat(MAX_TASK_MESSAGE_LENGTH);
    expect(messages(run([started, { ...sending, text }]))[0]?.text).toBe(text);
  });

  it("un message après la fin ne relance pas le journal", () => {
    const board = run([started, finished, sending]);
    expect(board["a1"]?.finished).toBe(true);
    expect(board["a1"]?.entries.map((e) => e.kind)).toEqual([
      "started",
      "finished",
      "user_message",
    ]);
  });

  it("liaison coupée : un envoi sans réponse est « non confirmé », puis peut repartir", () => {
    const lost = run([started, sending, { type: "unlinked" }]);
    expect(messages(lost)).toMatchObject([{ delivery: "unconfirmed" }]);
    expect(messages(run([sending], lost))).toMatchObject([{ delivery: "sending" }]);
  });

  it("ne change rien pour une lecture ou un refus d'un message inconnu", () => {
    const board = run([started]);
    expect(applyToJournals(board, read, 1)).toBe(board);
    expect(applyToJournals(board, rejected, 1)).toBe(board);
    expect(applyToJournals(board, { type: "unlinked" }, 1)).toBe(board);
  });
});
