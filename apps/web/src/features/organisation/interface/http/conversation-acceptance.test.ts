import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import { agentFixture, officeFixture } from "../../../../testing/organisation-fixtures";
import type { IdGenerator } from "../../application/ports";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

// Tests d'acceptation de #126 au niveau des routes `/api/conversation/**` : agent congédié (422) et
// isolation entre deux entreprises (#123) sur chaque route de la discussion.

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const OFFICE = "10000000-0000-4000-8000-000000000001";
const AGENT = "10000000-0000-4000-8000-000000000101";

const call = (method: string, path: string, body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

const world = async () => {
  const w = createHttpWorld({ ids: new UuidSequence() });
  await w.uowFor().run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE }));
    await tx.agents.save(agentFixture({ id: AGENT, officeId: OFFICE }));
  });
  return w;
};

async function proposeAsA(w: Awaited<ReturnType<typeof world>>) {
  const sent = await json(
    await handlers.sendConversationMessage(
      call("POST", "/api/conversation/messages", { content: "Une page FAQ" }),
      w.deps,
    ),
  );
  const reply = await json(
    await handlers.recordCeoReply(
      call("POST", "/api/conversation/ceo-replies", {
        conversationId: sent.conversation.id,
        requestId: "req-propose",
        content: "Je propose.",
        proposal: { title: "FAQ", officeId: OFFICE, agentId: AGENT, reason: "Libre." },
      }),
      w.deps,
    ),
  );
  return { conversationId: sent.conversation.id as Id, messageId: reply.message.id as Id };
}

describe("#126 : routes de la discussion avec le CEO", () => {
  it("agent congédié depuis la proposition : 422, aucune tâche, la proposition reste en attente", async () => {
    const w = await world();
    const { messageId } = await proposeAsA(w);
    await w.uowFor().run((tx) => tx.agents.delete(AGENT));
    const response = await handlers.acceptTaskProposal(
      call("POST", `/api/conversation/messages/${messageId}/accept`, {}),
      w.deps,
      { messageId },
    );
    expect(response.status).toBe(422);
    expect(w.uowFor().snapshot().tasks).toEqual([]);
    const page = await json(
      await handlers.getConversation(call("GET", "/api/conversation"), w.deps),
    );
    expect(
      page.messages.find((m: { id: string }) => m.id === messageId).proposal.decision.status,
    ).toBe("pending");
  });

  it("message de 2 001 caractères refusé (422) côté serveur, 2 000 accepté", async () => {
    const w = await world();
    const send = (content: string) =>
      handlers.sendConversationMessage(
        call("POST", "/api/conversation/messages", { content }),
        w.deps,
      );
    expect((await send("x".repeat(2_001))).status).toBe(422);
    expect((await send("x".repeat(2_000))).status).toBe(201);
  });

  it("l'entreprise B ne lit, n'écrit et ne modifie rien dans la conversation de A", async () => {
    const w = await world();
    const { conversationId, messageId } = await proposeAsA(w);
    w.companyIdOf("user-b");
    w.currentUser.signIn("user-b");

    // Lecture : historique et contexte vides.
    expect(
      await json(await handlers.getConversation(call("GET", "/api/conversation"), w.deps)),
    ).toMatchObject({
      conversation: null,
      messages: [],
    });
    const context = await json(
      await handlers.getConversationContext(call("GET", "/api/conversation/context"), w.deps),
    );
    expect(JSON.stringify(context)).not.toContain("Une page FAQ");
    expect(JSON.stringify(context)).not.toContain("Je propose");

    // Écriture d'une réponse du CEO dans la conversation de A : refusée.
    const forged = await handlers.recordCeoReply(
      call("POST", "/api/conversation/ceo-replies", {
        conversationId,
        requestId: "req-intrus",
        content: "Intrus",
      }),
      w.deps,
    );
    expect(forged.status).toBe(404);

    // « Nouvelle conversation » de B ne ferme pas celle de A.
    await handlers.startNewConversation(call("POST", "/api/conversation/new", {}), w.deps);
    w.currentUser.signIn("user-test");
    const pageA = await json(
      await handlers.getConversation(call("GET", "/api/conversation"), w.deps),
    );
    expect(pageA.conversation.id).toBe(conversationId);
    expect(pageA.messages.map((m: { content: string }) => m.content)).toEqual([
      "Je propose.",
      "Une page FAQ",
    ]);
    expect(w.uowFor().snapshot().tasks).toEqual([]);
    expect(messageId).toBeTruthy();
  });
});
