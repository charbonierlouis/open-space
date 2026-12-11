import { MAX_CEO_CHAT_MESSAGE_LENGTH, MAX_CEO_REPLY_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

// Un message de 2 500 caractères serait accepté par le serveur puis refusé par le bridge : le serveur
// applique la borne du protocole (#126).

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const call = (path: string, body: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { host: "localhost:3000", "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("bornes HTTP de la discussion", () => {
  it("POST /api/conversation/messages refuse 2 500 caractères (422) et accepte la borne", async () => {
    const w = createHttpWorld({ ids: new UuidSequence() });
    const tooLong = await handlers.sendConversationMessage(
      call("/api/conversation/messages", { content: "x".repeat(2_500) }),
      w.deps,
    );
    expect(tooLong.status).toBe(422);
    const limit = await handlers.sendConversationMessage(
      call("/api/conversation/messages", { content: "x".repeat(MAX_CEO_CHAT_MESSAGE_LENGTH) }),
      w.deps,
    );
    expect(limit.status).toBe(201);
  });

  it("POST /api/conversation/ceo-replies refuse une réponse de plus de MAX_CEO_REPLY_LENGTH", async () => {
    const w = createHttpWorld({ ids: new UuidSequence() });
    const sent = await handlers.sendConversationMessage(
      call("/api/conversation/messages", { content: "Bonjour" }),
      w.deps,
    );
    const { conversation } = (await sent.json()) as { conversation: { id: string } };
    const reply = (length: number) =>
      handlers.recordCeoReply(
        call("/api/conversation/ceo-replies", {
          conversationId: conversation.id,
          requestId: `req-${length}`,
          content: "y".repeat(length),
        }),
        w.deps,
      );
    expect((await reply(MAX_CEO_REPLY_LENGTH + 1)).status).toBe(422);
    expect((await reply(MAX_CEO_REPLY_LENGTH)).status).toBe(201);
  });
});
