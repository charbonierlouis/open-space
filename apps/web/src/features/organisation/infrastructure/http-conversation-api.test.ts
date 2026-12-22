import { describe, expect, it } from "vitest";
import { conversationMessageFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { toTaskView } from "../../../testing/to-task-view";
import type { FetchLike } from "./http-company-api";
import { HttpConversationApi } from "./http-conversation-api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeFetch(respond: (url: string, init?: RequestInit) => Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  return { fetchFn, calls };
}

const user = conversationMessageFixture({ id: "m1", seq: 1, content: "Bonjour" });
const ceo = conversationMessageFixture({
  id: "m2",
  seq: 2,
  author: "ceo",
  content: "Je propose.",
  proposal: {
    task: { title: "FAQ", description: null, officeId: "o", agentId: "a", reason: "Parce que." },
    decision: { status: "pending" },
  },
});
const accepted = {
  ...ceo,
  proposal: {
    task: (ceo.proposal as { task: object }).task,
    decision: { status: "accepted", taskId: "t1", at: 9 },
  },
};

describe("HttpConversationApi.history : GET /api/conversation", () => {
  it("renvoie la page du plus ancien au plus récent (le serveur la sert du plus récent au plus ancien)", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, {
        conversation: { id: "conv-1" },
        messages: [ceo, user],
        nextBefore: 1,
        unreadCount: 2,
      }),
    );
    const result = await new HttpConversationApi(fetchFn).history({ before: 5, limit: 2 });
    expect(calls[0]?.url).toBe("/api/conversation?limit=2&before=5");
    expect(calls[0]?.init?.cache).toBe("no-store");
    expect(result).toEqual({
      ok: true,
      value: { conversationId: "conv-1", messages: [user, ceo], nextBefore: 1, unreadCount: 2 },
    });
  });

  it("sans conversation : page vide", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { conversation: null, messages: [], nextBefore: null, unreadCount: 0 }),
    );
    const result = await new HttpConversationApi(fetchFn).history();
    expect(calls[0]?.url).toBe("/api/conversation");
    expect(result).toEqual({
      ok: true,
      value: { conversationId: null, messages: [], nextBefore: null, unreadCount: 0 },
    });
  });

  it("une réponse hors forme est indisponible (jamais une valeur supposée)", async () => {
    for (const body of [
      null,
      { messages: "non", nextBefore: null, unreadCount: 0 },
      {
        conversation: null,
        messages: [{ ...user, author: "robot" }],
        nextBefore: null,
        unreadCount: 0,
      },
      { conversation: null, messages: [{ ...user, content: 4 }], nextBefore: null, unreadCount: 0 },
      { conversation: null, messages: [], nextBefore: "x", unreadCount: 0 },
      { conversation: null, messages: [], nextBefore: null, unreadCount: -1 },
      {
        conversation: null,
        messages: [{ ...ceo, proposal: { task: {}, decision: { status: "pending" } } }],
        nextBefore: null,
        unreadCount: 0,
      },
      {
        conversation: null,
        messages: [
          {
            ...ceo,
            proposal: { task: (ceo.proposal as { task: object }).task, decision: { status: "?" } },
          },
        ],
        nextBefore: null,
        unreadCount: 0,
      },
    ]) {
      const { fetchFn } = fakeFetch(() => json(200, body));
      expect(await new HttpConversationApi(fetchFn).history()).toEqual({
        ok: false,
        error: { kind: "unavailable" },
      });
    }
  });

  it("401 : pas de session ; réseau coupé : indisponible", async () => {
    const lost = fakeFetch(() => json(401, {}));
    expect(await new HttpConversationApi(lost.fetchFn).history()).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
    const down: FetchLike = async () => {
      throw new TypeError("réseau");
    };
    expect(await new HttpConversationApi(down).history()).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("HttpConversationApi.context : GET /api/conversation/context", () => {
  it("renvoie la fenêtre envoyée au CEO", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { conversationId: "conv-1", summary: "Résumé", messages: [user, ceo] }),
    );
    const result = await new HttpConversationApi(fetchFn).context();
    expect(calls[0]?.url).toBe("/api/conversation/context");
    expect(result).toEqual({
      ok: true,
      value: { conversationId: "conv-1", summary: "Résumé", messages: [user, ceo] },
    });
  });

  it("un résumé absent reste null", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(200, { conversationId: "conv-1", summary: null, messages: [] }),
    );
    expect(await new HttpConversationApi(fetchFn).context()).toMatchObject({
      ok: true,
      value: { summary: null },
    });
  });
});

describe("écritures", () => {
  it("send : POST /api/conversation/messages { content }", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(201, { conversation: { id: "conv-1" }, message: user }),
    );
    const result = await new HttpConversationApi(fetchFn).send("Bonjour");
    expect(calls[0]?.url).toBe("/api/conversation/messages");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ content: "Bonjour" });
    expect(result).toEqual({ ok: true, value: { conversationId: "conv-1", message: user } });
  });

  it("send : le refus du serveur garde son message", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(422, { error: { code: "invalid", message: "Message trop long.", field: "content" } }),
    );
    expect(await new HttpConversationApi(fetchFn).send("x")).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", message: "Message trop long.", field: "content" },
    });
  });

  it("recordReply : une routine est relayée avec kind, planning et fuseau (description absente : null)", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(201, { conversation: { id: "conv-1" }, message: ceo }),
    );
    const api = new HttpConversationApi(fetchFn);
    await api.recordReply({
      conversationId: "conv-1",
      requestId: "req-1",
      content: "",
      proposal: {
        kind: "routine",
        title: "Rapport",
        officeId: "o",
        agentId: "a",
        schedule: { kind: "monthly", dayOfMonth: 31, time: { hour: 23, minute: 59 } },
        timeZone: "Europe/Paris",
        reason: "Parce que.",
      },
    });
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      conversationId: "conv-1",
      requestId: "req-1",
      content: "",
      proposal: {
        kind: "routine",
        title: "Rapport",
        description: null,
        officeId: "o",
        agentId: "a",
        schedule: { kind: "monthly", dayOfMonth: 31, time: { hour: 23, minute: 59 } },
        timeZone: "Europe/Paris",
        reason: "Parce que.",
      },
    });
  });

  it("recordReply : la description absente est envoyée comme null, jamais undefined", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(201, { conversation: { id: "conv-1" }, message: ceo }),
    );
    const api = new HttpConversationApi(fetchFn);
    await api.recordReply({
      conversationId: "conv-1",
      requestId: "req-1",
      content: "Je propose.",
      proposal: { title: "FAQ", officeId: "o", agentId: "a", reason: "Parce que." },
    });
    expect(calls[0]?.url).toBe("/api/conversation/ceo-replies");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      conversationId: "conv-1",
      requestId: "req-1",
      content: "Je propose.",
      proposal: {
        title: "FAQ",
        description: null,
        officeId: "o",
        agentId: "a",
        reason: "Parce que.",
      },
    });
    await api.recordReply({
      conversationId: "conv-1",
      requestId: "req-2",
      content: "Seul.",
      proposal: null,
    });
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
      conversationId: "conv-1",
      requestId: "req-2",
      content: "Seul.",
    });
  });

  it("recordReply : rend le message et si la proposition a été retirée par le serveur", async () => {
    const draft = { conversationId: "conv-1", requestId: "req-1", content: "x", proposal: null };
    const kept = fakeFetch(() =>
      json(201, { conversation: { id: "conv-1" }, message: ceo, proposalDropped: false }),
    );
    expect(await new HttpConversationApi(kept.fetchFn).recordReply(draft)).toEqual({
      ok: true,
      value: { message: ceo, proposalDropped: false },
    });
    const dropped = fakeFetch(() =>
      json(201, { conversation: { id: "conv-1" }, message: ceo, proposalDropped: true }),
    );
    expect(await new HttpConversationApi(dropped.fetchFn).recordReply(draft)).toEqual({
      ok: true,
      value: { message: ceo, proposalDropped: true },
    });
  });

  it("recordReply : 409 conversation_closed est un refus affichable", async () => {
    const { fetchFn } = fakeFetch(() =>
      json(409, {
        error: { code: "conversation_closed", message: "Cette conversation est terminée." },
      }),
    );
    expect(
      await new HttpConversationApi(fetchFn).recordReply({
        conversationId: "c",
        requestId: "req-1",
        content: "x",
        proposal: null,
      }),
    ).toMatchObject({ ok: false, error: { kind: "rejected", code: "conversation_closed" } });
  });

  it("startNew : POST /api/conversation/new avec un corps {}", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(201, { conversation: { id: "conv-2" } }));
    expect(await new HttpConversationApi(fetchFn).startNew()).toEqual({
      ok: true,
      value: { conversationId: "conv-2" },
    });
    expect(calls[0]?.url).toBe("/api/conversation/new");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({});
  });

  it("markRead : avec ou sans upToSeq, rend le nombre de non-lus", async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { unreadCount: 1 }));
    const api = new HttpConversationApi(fetchFn);
    expect(await api.markRead(7)).toEqual({ ok: true, value: { unreadCount: 1 } });
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ upToSeq: 7 });
    await api.markRead();
    expect(calls[1]?.url).toBe("/api/conversation/read");
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({});
  });

  it("accept : envoie les corrections, rend le message et la tâche créée", async () => {
    const task = taskFixture({ id: "t1", title: "FAQ complète" });
    const { fetchFn, calls } = fakeFetch(() =>
      json(200, { message: accepted, task: toTaskView(task) }),
    );
    const result = await new HttpConversationApi(fetchFn).accept("m 2", { title: "FAQ complète" });
    expect(calls[0]?.url).toBe("/api/conversation/messages/m%202/accept");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ title: "FAQ complète" });
    expect(result).toMatchObject({
      ok: true,
      value: { message: accepted, task: { id: "t1", title: "FAQ complète" } },
    });
  });

  it("accept sans correction : corps {} ; 422 : l'agent a été congédié", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      json(422, { error: { code: "unknown_reference", message: "Agent introuvable." } }),
    );
    const result = await new HttpConversationApi(fetchFn).accept("m2");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({});
    expect(result).toEqual({
      ok: false,
      error: { kind: "rejected", code: "unknown_reference", message: "Agent introuvable." },
    });
  });

  it("decline : POST …/decline avec {}, rend le message", async () => {
    const declined = {
      ...ceo,
      proposal: {
        task: (ceo.proposal as { task: object }).task,
        decision: { status: "declined", at: 9 },
      },
    };
    const { fetchFn, calls } = fakeFetch(() => json(200, { message: declined }));
    expect(await new HttpConversationApi(fetchFn).decline("m2")).toEqual({
      ok: true,
      value: declined,
    });
    expect(calls[0]?.url).toBe("/api/conversation/messages/m2/decline");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({});
  });
});

describe("HttpConversationApi : routine et recrutement acceptés (#302)", () => {
  const withProposal = (proposal: unknown) => ({ ...ceo, proposal });
  const recruitment = {
    profileId: "reviewer",
    jobTitle: "Relectrice de code",
    officeId: "o",
    reason: "Parce que.",
  };
  const hired = { status: "accepted", agentId: "a9", agentName: "Rose (2)", at: 9 };
  const answer = (body: unknown) =>
    new HttpConversationApi(fakeFetch(() => json(200, body)).fetchFn);

  it("accept d'une routine : `{ message, routine }` est un succès, sans tâche", async () => {
    const message = withProposal({
      routine: {
        title: "Rapport",
        description: null,
        officeId: "o",
        agentId: "a",
        schedule: { kind: "daily", time: { hour: 8, minute: 0 } },
        timeZone: "UTC",
        reason: "Parce que.",
      },
      decision: { status: "accepted", routineId: "ro-1", at: 9 },
    });
    expect(await answer({ message, routine: { id: "ro-1" } }).accept("m2")).toEqual({
      ok: true,
      value: { message, task: null },
    });
  });

  it("accept d'un recrutement : `{ message, agent }` est un succès, le nom final est gardé", async () => {
    const message = withProposal({ recruitment, decision: hired });
    expect(await answer({ message, agent: { id: "a9" } }).accept("m2")).toEqual({
      ok: true,
      value: { message, task: null },
    });
  });

  it("accept d'une tâche sans `task` dans la réponse : indisponible", async () => {
    expect(await answer({ message: accepted }).accept("m2")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });

  it("relit un recrutement dans ses trois états ; hors forme : indisponible", async () => {
    const read = (proposal: unknown) =>
      answer({
        conversation: { id: "conv-1" },
        messages: [withProposal(proposal)],
        nextBefore: null,
        unreadCount: 0,
      }).history();
    for (const decision of [{ status: "pending" }, hired, { status: "declined", at: 9 }]) {
      const proposal = { recruitment, decision };
      expect(await read(proposal)).toMatchObject({ ok: true, value: { messages: [{ proposal }] } });
    }
    for (const proposal of [
      { recruitment: { ...recruitment, jobTitle: 1 }, decision: { status: "pending" } },
      { recruitment, decision: { ...hired, agentName: undefined } },
    ]) {
      expect((await read(proposal)).ok).toBe(false);
    }
  });
});
