import {
  MAX_CEO_CHAT_MESSAGE_LENGTH,
  MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH,
  MAX_CEO_REPLY_LENGTH,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  MAX_CEO_MESSAGE_LENGTH,
  MAX_USER_MESSAGE_LENGTH,
  appendMessage,
  startConversation,
} from "./conversation";
import { createTaskProposal } from "./task-proposal";

// Écart corrigé (#126) : le serveur acceptait 4 000 / 8 000 caractères alors que le bridge refuse
// (`invalid_request`) un message de plus de 2 000 et une réponse de plus de 3 000 : la borne du web
// est celle du protocole, pas davantage.

const conversation = startConversation({ id: "conv-1", now: 100 });
const append = (author: "user" | "ceo", length: number) =>
  appendMessage(conversation, { id: "m-1", now: 200 }, { author, content: "x".repeat(length) });

describe("bornes du message alignées sur le protocole", () => {
  it("le message de l'utilisateur est borné à MAX_CEO_CHAT_MESSAGE_LENGTH", () => {
    expect(MAX_USER_MESSAGE_LENGTH).toBe(MAX_CEO_CHAT_MESSAGE_LENGTH);
    expect(append("user", MAX_CEO_CHAT_MESSAGE_LENGTH).ok).toBe(true);
    expect(append("user", 2_500)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "content" },
    });
  });

  it("la réponse du CEO est bornée à MAX_CEO_REPLY_LENGTH", () => {
    expect(MAX_CEO_MESSAGE_LENGTH).toBe(MAX_CEO_REPLY_LENGTH);
    expect(append("ceo", MAX_CEO_REPLY_LENGTH).ok).toBe(true);
    expect(append("ceo", MAX_CEO_REPLY_LENGTH + 1)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "content" },
    });
  });

  it("la description proposée est bornée à MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH", () => {
    const draft = (length: number) =>
      createTaskProposal(
        {
          title: "Page FAQ",
          description: "d".repeat(length),
          officeId: "office",
          agentId: "agent",
          reason: "Elle connaît le site.",
        },
        { id: "office" },
        { id: "agent", kind: "hired", officeId: "office" },
      );
    expect(draft(MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH).ok).toBe(true);
    expect(draft(MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH + 1)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "description" },
    });
  });
});
