import { describe, expect, it } from "vitest";
import {
  MAX_CEO_MESSAGE_LENGTH,
  MAX_USER_MESSAGE_LENGTH,
  acceptMessageProposal,
  appendMessage,
  declineMessageProposal,
  endConversation,
  markConversationRead,
  startConversation,
  type Conversation,
  type ConversationMessage,
} from "./conversation";
import type { TaskProposal } from "./task-proposal";

const proposal: TaskProposal = {
  title: "Page FAQ",
  description: null,
  officeId: "office-web",
  agentId: "camille",
  reason: "Camille connaît le site.",
};

const fresh = (): Conversation => startConversation({ id: "conv-1", now: 100 });

const append = (
  conversation: Conversation,
  input: { author: "user" | "ceo"; content: string; proposal?: TaskProposal | null },
  id = "m-1",
  now = 200,
) => appendMessage(conversation, { id, now }, input);

function appended(conversation: Conversation, input: Parameters<typeof append>[1], id = "m-1") {
  const result = append(conversation, input, id);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

describe("startConversation", () => {
  it("démarre vide, ouverte, sans résumé ni message lu", () => {
    expect(fresh()).toEqual({
      id: "conv-1",
      createdAt: 100,
      updatedAt: 100,
      endedAt: null,
      lastSeq: 0,
      lastReadSeq: 0,
      summary: "",
      summarizedThrough: 0,
    });
  });
});

describe("appendMessage", () => {
  it("numérote les messages à la suite, rogne le contenu et date la conversation", () => {
    const first = appended(fresh(), { author: "user", content: "  Où en est l'équipe ?  " });
    expect(first.message).toEqual({
      id: "m-1",
      conversationId: "conv-1",
      seq: 1,
      author: "user",
      content: "Où en est l'équipe ?",
      proposal: null,
      createdAt: 200,
    });
    expect(first.conversation).toMatchObject({ lastSeq: 1, updatedAt: 200 });
    const second = appended(first.conversation, { author: "ceo", content: "Tout va bien." }, "m-2");
    expect(second.message.seq).toBe(2);
    expect(second.conversation.lastSeq).toBe(2);
  });

  it("refuse un message vide ou blanc, ou trop long, selon son auteur", () => {
    for (const content of ["", "   \n"]) {
      expect(append(fresh(), { author: "user", content })).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "content" },
      });
    }
    expect(
      append(fresh(), { author: "user", content: "x".repeat(MAX_USER_MESSAGE_LENGTH + 1) }),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "content" } });
    expect(
      append(fresh(), { author: "user", content: "x".repeat(MAX_USER_MESSAGE_LENGTH) }).ok,
    ).toBe(true);
    expect(
      append(fresh(), { author: "ceo", content: "x".repeat(MAX_USER_MESSAGE_LENGTH + 1) }).ok,
    ).toBe(true);
    expect(
      append(fresh(), { author: "ceo", content: "x".repeat(MAX_CEO_MESSAGE_LENGTH + 1) }),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "content" } });
  });

  it("la réponse du CEO porte une proposition en attente ; l'utilisateur ne peut pas en porter", () => {
    const { message } = appended(fresh(), { author: "ceo", content: "Je propose ceci.", proposal });
    expect(message.proposal).toEqual({ task: proposal, decision: { status: "pending" } });
    expect(append(fresh(), { author: "user", content: "Crée-la", proposal })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "proposal" },
    });
  });

  it("la réponse du CEO peut n'être qu'une proposition (texte vide) ; sans proposition, elle reste refusée", () => {
    const { message } = appended(fresh(), { author: "ceo", content: "  ", proposal });
    expect(message).toMatchObject({ content: "", proposal: { decision: { status: "pending" } } });
    expect(append(fresh(), { author: "ceo", content: "" })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "content" },
    });
    expect(append(fresh(), { author: "user", content: "", proposal })).toMatchObject({
      ok: false,
    });
  });

  it("refuse d'écrire dans une conversation terminée", () => {
    const ended = endConversation(fresh(), 300);
    expect(append(ended, { author: "user", content: "Allô ?" })).toMatchObject({
      ok: false,
      error: { code: "conversation_closed" },
    });
  });
});

describe("endConversation et markConversationRead", () => {
  it("terminer date la fin sans toucher au contenu", () => {
    expect(endConversation(fresh(), 300)).toMatchObject({ endedAt: 300, updatedAt: 300 });
  });

  it("marquer lu avance le repère, jamais en arrière ni au-delà du dernier message", () => {
    let conversation = fresh();
    for (const id of ["m-1", "m-2", "m-3"]) {
      conversation = appended(conversation, { author: "ceo", content: id }, id).conversation;
    }
    const read = markConversationRead(conversation, 2, 400);
    expect(read.lastReadSeq).toBe(2);
    expect(markConversationRead(read, 1, 500).lastReadSeq).toBe(2);
    expect(markConversationRead(read, 99, 500).lastReadSeq).toBe(3);
  });
});

describe("état d'une proposition", () => {
  const withProposal = (): ConversationMessage =>
    appended(fresh(), { author: "ceo", content: "Je propose.", proposal }).message;

  it("acceptée : garde l'identifiant de la tâche créée et l'instant", () => {
    const result = acceptMessageProposal(withProposal(), "task-9", 500);
    expect(result).toMatchObject({
      ok: true,
      value: {
        proposal: { task: proposal, decision: { status: "accepted", taskId: "task-9", at: 500 } },
      },
    });
  });

  it("refusée : garde l'instant", () => {
    expect(declineMessageProposal(withProposal(), 500)).toMatchObject({
      ok: true,
      value: { proposal: { decision: { status: "declined", at: 500 } } },
    });
  });

  it("une proposition tranchée ne change plus (proposal_decided)", () => {
    const accepted = acceptMessageProposal(withProposal(), "task-9", 500);
    if (!accepted.ok) throw new Error("attendu");
    expect(acceptMessageProposal(accepted.value, "task-10", 600)).toMatchObject({
      ok: false,
      error: { code: "proposal_decided" },
    });
    expect(declineMessageProposal(accepted.value, 600)).toMatchObject({
      ok: false,
      error: { code: "proposal_decided" },
    });
    const declined = declineMessageProposal(withProposal(), 500);
    if (!declined.ok) throw new Error("attendu");
    expect(acceptMessageProposal(declined.value, "task-10", 600)).toMatchObject({
      ok: false,
      error: { code: "proposal_decided" },
    });
  });

  it("un message sans proposition n'a rien à accepter ni à refuser (not_found)", () => {
    const plain = appended(fresh(), { author: "ceo", content: "Bonjour." }).message;
    expect(acceptMessageProposal(plain, "task-9", 500)).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(declineMessageProposal(plain, 500)).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });
});
