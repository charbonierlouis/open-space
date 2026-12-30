import type { Id } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../../testing/organisation-fixtures";
import type { IdGenerator } from "../../application/ports";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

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

async function world() {
  const w = createHttpWorld({ ids: new UuidSequence() });
  await w.uowFor().run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE }));
    await tx.agents.save(agentFixture({ id: AGENT, officeId: OFFICE }));
  });
  return w;
}

const base = `/api/agents/${AGENT}/conversation`;
const params = { agentId: AGENT };

describe("API des conversations avec un agent", () => {
  it("enregistre un échange, donne le contexte, liste, relit puis supprime", async () => {
    const { deps } = await world();
    const sent = await handlers.sendAgentChatMessage(
      call("POST", `${base}/messages`, { content: "Salut" }),
      deps,
      params,
    );
    expect(sent.status).toBe(201);
    const { conversation } = await json(sent);
    const replied = await handlers.recordAgentChatReply(
      call("POST", `${base}/replies`, {
        conversationId: conversation.id,
        requestId: "r1",
        content: "Bonjour",
      }),
      deps,
      params,
    );
    expect(replied.status).toBe(201);

    const open = await json(await handlers.getAgentConversation(call("GET", base), deps, params));
    expect(open.messages.map((m: { author: string }) => m.author)).toEqual(["user", "agent"]);

    const context = await json(
      await handlers.getAgentChatContext(call("GET", `${base}/context`), deps, params),
    );
    expect(context).toMatchObject({
      conversationId: conversation.id,
      history: [
        { author: "user", text: "Salut" },
        { author: "agent", text: "Bonjour" },
      ],
    });

    expect(
      (await handlers.startAgentConversation(call("POST", `${base}/new`, {}), deps, params)).status,
    ).toBe(201);
    const list = await json(
      await handlers.listAgentConversations(call("GET", `${base}s`), deps, params),
    );
    expect(list.conversations).toHaveLength(2);

    const old = { agentId: AGENT, conversationId: conversation.id as string };
    const path = `${base}s/${old.conversationId}`;
    const past = await json(await handlers.getPastAgentConversation(call("GET", path), deps, old));
    expect(past.messages).toHaveLength(2);
    expect((await handlers.deleteAgentConversation(call("DELETE", path), deps, old)).status).toBe(
      204,
    );
    expect((await handlers.getPastAgentConversation(call("GET", path), deps, old)).status).toBe(
      404,
    );
  });

  it("refuse un message trop long (422) et un champ inconnu", async () => {
    const { deps } = await world();
    const post = async (body: object) =>
      (await handlers.sendAgentChatMessage(call("POST", `${base}/messages`, body), deps, params))
        .status;
    expect(await post({ content: "a".repeat(2_001) })).toBe(422);
    expect(await post({ content: "x", author: "agent" })).toBe(400);
  });
});
