import { describe, expect, it } from "vitest";
import { HttpAgentConversationApi } from "./http-agent-conversation-api";

const message = {
  id: "m-1",
  conversationId: "c-1",
  seq: 1,
  author: "user",
  content: "Bonjour",
  createdAt: 1,
};

function setup(status: number, body: unknown) {
  const calls: { url: string; method: string }[] = [];
  const api = new HttpAgentConversationApi(async (url, init) => {
    calls.push({ url: String(url), method: init?.method ?? "GET" });
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  });
  return { api, calls };
}

describe("HttpAgentConversationApi", () => {
  it("lit la conversation en cours ou une ancienne", async () => {
    const { api, calls } = setup(200, {
      conversation: { id: "c-1" },
      messages: [message],
      nextBefore: null,
    });
    const page = await api.history("a-1");
    expect(page.ok && page.value).toEqual({
      conversationId: "c-1",
      messages: [message],
      nextBefore: null,
    });
    await api.history("a-1", { conversationId: "c-0", before: 5 });
    expect(calls.map((c) => c.url)).toEqual([
      "/api/agents/a-1/conversation",
      "/api/agents/a-1/conversations/c-0?before=5",
    ]);
  });

  it("refuse une réponse illisible", async () => {
    const { api } = setup(200, { conversation: null, messages: [{ id: 1 }], nextBefore: null });
    expect(await api.history("a-1")).toEqual({ ok: false, error: { kind: "unavailable" } });
  });

  it("supprime une conversation", async () => {
    const { api, calls } = setup(204, null);
    expect((await api.remove("a-1", "c-1")).ok).toBe(true);
    expect(calls).toEqual([{ url: "/api/agents/a-1/conversations/c-1", method: "DELETE" }]);
  });

  it("enregistre un message et rend le refus affichable", async () => {
    const ok = setup(201, { message });
    const sent = await ok.api.send("a-1", "Bonjour");
    expect(sent.ok && sent.value.id).toBe("m-1");
    const refused = setup(422, { error: { code: "invalid", message: "Trop long." } });
    expect(await refused.api.send("a-1", "x")).toMatchObject({
      ok: false,
      error: { message: "Trop long." },
    });
  });
});
