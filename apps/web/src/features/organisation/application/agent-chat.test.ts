import { describe, expect, it } from "vitest";
import type { AgentChatContext, AgentChatMessage } from "../domain/agent-chat";
import { err, ok } from "../domain/result";
import { AgentChats, type AgentChatSession } from "./agent-chat";
import type { AgentConversationApi } from "./agent-conversation-api";
import type { AgentChatLink, AgentChatNotice, AgentChatRequest } from "./agent-chat-link";

class FakeApi implements AgentConversationApi {
  messages: AgentChatMessage[] = [];
  past: AgentChatMessage[] = [];
  failReply = false;
  replies = 0;
  removed: string[] = [];
  private seq = 0;

  private add(author: "user" | "agent", content: string): AgentChatMessage {
    this.seq += 1;
    const message = {
      id: `m-${this.seq}`,
      conversationId: "c-1",
      seq: this.seq,
      author,
      content,
      createdAt: this.seq,
    };
    this.messages.push(message);
    return message;
  }

  async history(_agentId: string, query: { conversationId?: string } = {}) {
    if (query.conversationId === "old") {
      return ok({ conversationId: "old", messages: this.past, nextBefore: null });
    }
    return ok({
      conversationId: this.messages.length ? "c-1" : null,
      messages: [...this.messages],
      nextBefore: null,
    });
  }
  async list() {
    return ok({ conversations: [{ id: "old", createdAt: 1, updatedAt: 2, endedAt: 3 }] });
  }
  async context() {
    const context: AgentChatContext = {
      conversationId: "c-1",
      agent: { name: "Camille", role: "Développeuse", instructions: "" },
      office: { name: "Studio" },
      workingDirectory: "/p",
      tasks: [],
      history: this.messages.map((m) => ({ author: m.author, text: m.content })),
      summary: "",
      model: "",
    };
    return ok(context);
  }
  async send(_agentId: string, content: string) {
    return ok(this.add("user", content));
  }
  async recordReply(_agentId: string, draft: { content: string }) {
    this.replies += 1;
    if (this.failReply) return err({ kind: "unavailable" as const });
    return ok(this.add("agent", draft.content));
  }
  async startNew() {
    this.messages = [];
    return ok(null);
  }
  async remove(_agentId: string, conversationId: string) {
    this.removed.push(conversationId);
    if (conversationId === "c-1") this.messages = [];
    return ok(null);
  }
}

class FakeLink implements AgentChatLink {
  sent: AgentChatRequest[] = [];
  cancelled: string[] = [];
  linked = true;
  private listeners = new Set<(notice: AgentChatNotice) => void>();
  subscribe(listener: (notice: AgentChatNotice) => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
  send(request: AgentChatRequest) {
    if (this.linked) this.sent.push(request);
    return this.linked;
  }
  cancel(requestId: string) {
    this.cancelled.push(requestId);
    return true;
  }
  emit(notice: AgentChatNotice) {
    for (const listener of this.listeners) listener(notice);
  }
}

function setup() {
  const api = new FakeApi();
  const link = new FakeLink();
  const timers: (() => void)[] = [];
  let next = 0;
  const chats = new AgentChats({
    api,
    link,
    ids: { newId: () => `r-${++next}` },
    scheduler: {
      schedule: (_delay: number, run: () => void) => {
        timers.push(run);
        return () => void timers.splice(timers.indexOf(run), 1);
      },
    },
  });
  const chat: AgentChatSession = chats.for("a-1");
  return { api, link, timers, chats, chat };
}

const settle = async () => {
  for (let turn = 0; turn < 20; turn += 1) await null;
};
const lastRequest = (link: FakeLink) => link.sent.at(-1)!.requestId;

describe("AgentChats", () => {
  it("enregistre le message, l'envoie et affiche la réponse au fil de l'eau", async () => {
    const { chat, chats, link, api } = setup();
    await chat.open();
    expect(await chat.send("  Bonjour ")).toBe(true);
    await settle();
    expect(link.sent[0]).toMatchObject({ agentId: "a-1", message: "Bonjour" });
    expect(chats.writingAgentIds()).toEqual(["a-1"]);

    link.emit({ type: "delta", requestId: lastRequest(link), seq: 0, text: "Sa" });
    link.emit({ type: "delta", requestId: lastRequest(link), seq: 1, text: "lut" });
    expect(chat.getState().exchange).toMatchObject({ phase: "writing", text: "Salut" });

    link.emit({ type: "done", requestId: lastRequest(link), text: "Salut !", truncated: false });
    await settle();
    expect(chat.getState().exchange).toBeNull();
    expect(chat.getState().messages.map((m) => m.content)).toEqual(["Bonjour", "Salut !"]);
    expect(chats.writingAgentIds()).toEqual([]);
    expect(api.replies).toBe(1);
  });

  it("refuse un message vide ou de plus de 2 000 caractères", async () => {
    const { chat, link } = setup();
    expect(await chat.send("   ")).toBe(false);
    expect(await chat.send("a".repeat(2001))).toBe(false);
    expect(link.sent).toEqual([]);
  });

  it("ne traite qu'un message à la fois", async () => {
    const { chat, link } = setup();
    await chat.send("Un");
    await settle();
    expect(await chat.send("Deux")).toBe(false);
    expect(link.sent).toHaveLength(1);
  });

  it("garde le message et propose de réessayer après un échec", async () => {
    const { chat, chats, link, api } = setup();
    await chat.send("Bonjour");
    await settle();
    link.emit({ type: "failed", requestId: lastRequest(link), reason: "chat_limit" });
    expect(chat.getState().exchange).toMatchObject({ phase: "failed", reason: "chat_limit" });
    expect(chats.writingAgentIds()).toEqual([]);
    await chat.retry();
    await settle();
    expect(link.sent).toHaveLength(2);
    expect(api.messages).toHaveLength(1);
  });

  it("arrête la réponse après le délai", async () => {
    const { chat, link, timers } = setup();
    await chat.send("Bonjour");
    await settle();
    timers.at(-1)!();
    expect(link.cancelled).toEqual([lastRequest(link)]);
    expect(chat.getState().exchange).toMatchObject({ phase: "failed", reason: "timeout" });
  });

  it("échoue si l'ordinateur n'est pas relié ou si la liaison est perdue", async () => {
    const { chat, link } = setup();
    link.linked = false;
    await chat.send("Bonjour");
    await settle();
    expect(chat.getState().exchange).toMatchObject({ reason: "link_lost" });
    link.linked = true;
    await chat.retry();
    await settle();
    link.emit({ type: "unlinked" });
    expect(chat.getState().exchange).toMatchObject({ reason: "link_lost" });
  });

  it("s'arrête à la demande, même pendant la préparation", async () => {
    const { chat, chats, link } = setup();
    const sending = chat.send("Bonjour");
    await sending;
    chat.cancel();
    await settle();
    expect(chat.getState().exchange).toMatchObject({ reason: "cancelled" });
    expect(chats.writingAgentIds()).toEqual([]);
    expect(link.sent.length).toBe(link.cancelled.length);
  });

  it("réenregistre une réponse reçue sans redemander à l'agent", async () => {
    const { chat, link, api } = setup();
    api.failReply = true;
    await chat.send("Bonjour");
    await settle();
    link.emit({ type: "done", requestId: lastRequest(link), text: "Salut", truncated: false });
    await settle();
    expect(chat.getState().exchange).toMatchObject({ reason: "not_saved", text: "Salut" });
    api.failReply = false;
    await chat.retry();
    expect(link.sent).toHaveLength(1);
    expect(chat.getState().messages.at(-1)?.content).toBe("Salut");
  });

  it("ouvre une nouvelle conversation, relit une ancienne et la supprime", async () => {
    const { chat, api } = setup();
    api.past = [
      { id: "p", conversationId: "old", seq: 1, author: "user", content: "Hier", createdAt: 0 },
    ];
    api.messages = [{ ...api.past[0]!, id: "m", conversationId: "c-1", content: "Ici" }];
    await chat.open();
    await chat.startNew();
    expect(chat.getState().messages).toEqual([]);

    await chat.showHistory();
    expect(chat.getState().history?.map((c) => c.id)).toEqual(["old"]);
    await chat.view("old");
    expect(chat.getState()).toMatchObject({ viewing: "old" });
    expect(chat.getState().messages.map((m) => m.content)).toEqual(["Hier"]);

    await chat.remove("old");
    expect(api.removed).toEqual(["old"]);
    expect(chat.getState().viewing).toBeNull();
  });

  it("retrouve la conversation à la réouverture", async () => {
    const { chat, api } = setup();
    await api.send("a-1", "Avant");
    await chat.open();
    expect(chat.getState()).toMatchObject({ load: "ready" });
    expect(chat.getState().messages.map((m) => m.content)).toEqual(["Avant"]);
  });

  describe("chargement en retard", () => {
    /** Retient la réponse du prochain chargement : elle est lue tout de suite, livrée plus tard. */
    const holdNextHistory = (api: FakeApi) => {
      const read = api.history.bind(api);
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      api.history = async (...args) => {
        api.history = read;
        const page = await read(...args);
        await gate;
        return page;
      };
      return () => release();
    };
    const contents = (chat: AgentChatSession) => chat.getState().messages.map((m) => m.content);
    const oldMessage = (content: string): AgentChatMessage => ({
      id: "p",
      conversationId: "old",
      seq: 1,
      author: "user",
      content,
      createdAt: 0,
    });

    it("garde le premier message envoyé avant la fin du chargement", async () => {
      const { chat, api, link } = setup();
      const release = holdNextHistory(api);
      const opening = chat.open();
      await chat.send("Bonjour");
      release();
      await opening;
      await settle();
      expect(chat.getState()).toMatchObject({ load: "ready", conversationId: "c-1" });
      expect(contents(chat)).toEqual(["Bonjour"]);
      link.emit({ type: "done", requestId: lastRequest(link), text: "Salut", truncated: false });
      await settle();
      expect(api.replies).toBe(1);
      expect(chat.getState().exchange).toBeNull();
    });

    it("réunit les messages déjà enregistrés et celui envoyé entre-temps", async () => {
      const { chat, api } = setup();
      await api.send("a-1", "Avant");
      const release = holdNextHistory(api);
      const opening = chat.open();
      await chat.send("Après");
      release();
      await opening;
      expect(contents(chat)).toEqual(["Avant", "Après"]);
    });

    it("n'affiche pas deux fois un message que le chargement contient déjà", async () => {
      const { chat, api } = setup();
      const send = api.send.bind(api);
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      api.send = async (...args) => {
        const sent = await send(...args);
        await gate;
        return sent;
      };
      const sending = chat.send("Bonjour");
      await chat.open();
      release();
      await sending;
      expect(contents(chat)).toEqual(["Bonjour"]);
    });

    it("ne remplace pas l'ancienne conversation ouverte entre-temps", async () => {
      const { chat, api } = setup();
      api.past = [oldMessage("Hier")];
      await api.send("a-1", "Ici");
      const release = holdNextHistory(api);
      const opening = chat.open();
      await chat.view("old");
      release();
      await opening;
      expect(chat.getState().viewing).toBe("old");
      expect(contents(chat)).toEqual(["Hier"]);
    });

    it("n'ouvre pas l'ancienne conversation après un retour à celle en cours", async () => {
      const { chat, api } = setup();
      api.past = [oldMessage("Hier")];
      await api.send("a-1", "Ici");
      await chat.open();
      const release = holdNextHistory(api);
      const viewing = chat.view("old");
      await chat.open();
      release();
      await viewing;
      expect(chat.getState().viewing).toBeNull();
      expect(contents(chat)).toEqual(["Ici"]);
    });

    it("ne ramène pas l'ancien fil après « Nouvelle conversation »", async () => {
      const { chat, api } = setup();
      await api.send("a-1", "Avant");
      const release = holdNextHistory(api);
      const opening = chat.open();
      await chat.startNew();
      release();
      await opening;
      expect(chat.getState()).toMatchObject({ load: "ready", conversationId: null });
      expect(contents(chat)).toEqual([]);
    });

    it("n'affiche pas l'ancienne conversation comme celle en cours si le retour échoue", async () => {
      const { chat, api } = setup();
      api.past = [oldMessage("Hier")];
      await chat.open();
      await chat.view("old");
      api.history = async () => err({ kind: "unavailable" as const }) as never;
      await chat.open();
      expect(chat.getState()).toMatchObject({ load: "error", viewing: null });
      expect(contents(chat)).toEqual([]);
    });
  });
});
