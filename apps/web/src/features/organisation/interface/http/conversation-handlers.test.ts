import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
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
const OTHER_OFFICE = "10000000-0000-4000-8000-000000000002";
const AGENT = "10000000-0000-4000-8000-000000000101";
const OTHER_AGENT = "10000000-0000-4000-8000-000000000102";
const UNKNOWN = "20000000-0000-4000-8000-000000000000";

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

const PROPOSAL = {
  title: "Page FAQ",
  description: "Rédiger la FAQ.",
  officeId: OFFICE,
  agentId: AGENT,
  reason: "Ada connaît le site.",
};

const world = async () => {
  const w = createHttpWorld({ ids: new UuidSequence() });
  await w.uowFor().run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE }));
    await tx.offices.save(officeFixture({ id: OTHER_OFFICE, slot: { x: 1, y: 0 } }));
    await tx.agents.save(agentFixture({ id: AGENT, officeId: OFFICE }));
    await tx.agents.save(agentFixture({ id: OTHER_AGENT, name: "Zoé", officeId: OTHER_OFFICE }));
  });
  return w;
};
type World = Awaited<ReturnType<typeof world>>;

const send = async (w: World, content = "Il faudrait une page FAQ") =>
  json(
    await handlers.sendConversationMessage(
      call("POST", "/api/conversation/messages", { content }),
      w.deps,
    ),
  );

/** L'utilisateur écrit, le CEO répond avec une proposition ; renvoie l'identifiant du message du CEO. */
async function propose(w: World, proposal: object = PROPOSAL) {
  const sent = await send(w);
  const reply = await handlers.recordCeoReply(
    call("POST", "/api/conversation/ceo-replies", {
      conversationId: sent.conversation.id,
      requestId: "req-propose",
      content: "Je propose cette tâche.",
      proposal,
    }),
    w.deps,
  );
  return { reply, payload: await json(reply), conversationId: sent.conversation.id as Id };
}

describe("POST /api/conversation/messages", () => {
  it("enregistre le message de l'utilisateur : 201, conversation ouverte au besoin", async () => {
    const w = await world();
    const response = await handlers.sendConversationMessage(
      call("POST", "/api/conversation/messages", { content: " Où en est l'équipe ? " }),
      w.deps,
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const payload = await json(response);
    expect(payload.message).toMatchObject({
      author: "user",
      seq: 1,
      content: "Où en est l'équipe ?",
      proposal: null,
    });
    expect(payload.conversation).toMatchObject({ id: payload.message.conversationId, lastSeq: 1 });
    expect(payload.conversation).not.toHaveProperty("summary");
  });

  it("valide la forme (content requis, texte) et le contenu (vide, trop long)", async () => {
    const w = await world();
    for (const body of [{}, { content: 3 }, { content: "ok", extra: 1 }]) {
      const response = await handlers.sendConversationMessage(
        call("POST", "/api/conversation/messages", body),
        w.deps,
      );
      expect(response.status).toBe(400);
    }
    const blank = await handlers.sendConversationMessage(
      call("POST", "/api/conversation/messages", { content: "  " }),
      w.deps,
    );
    expect(blank.status).toBe(422);
    expect((await json(blank)).error).toMatchObject({ code: "invalid", field: "content" });
    const long = await handlers.sendConversationMessage(
      call("POST", "/api/conversation/messages", { content: "x".repeat(4_001) }),
      w.deps,
    );
    expect(long.status).toBe(422);
  });
});

describe("POST /api/conversation/ceo-replies", () => {
  it("enregistre la réponse et sa proposition en attente : 201, aucune tâche créée", async () => {
    const w = await world();
    const { reply, payload } = await propose(w);
    expect(reply.status).toBe(201);
    expect(payload.message).toMatchObject({
      author: "ceo",
      seq: 2,
      proposal: { task: PROPOSAL, decision: { status: "pending" } },
    });
    expect(w.uowFor().snapshot().tasks).toEqual([]);
  });

  it("accepte une réponse sans texte quand elle porte une proposition ; sans proposition, 422", async () => {
    const w = await world();
    const sent = await send(w);
    const conversationId = sent.conversation.id;
    const alone = await handlers.recordCeoReply(
      call("POST", "/api/conversation/ceo-replies", {
        conversationId,
        requestId: "req-alone",
        content: "",
        proposal: PROPOSAL,
      }),
      w.deps,
    );
    expect(alone.status).toBe(201);
    expect((await json(alone)).message).toMatchObject({
      author: "ceo",
      content: "",
      proposal: { decision: { status: "pending" } },
    });
    const empty = await handlers.recordCeoReply(
      call("POST", "/api/conversation/ceo-replies", {
        conversationId,
        requestId: "req-empty",
        content: "",
      }),
      w.deps,
    );
    expect(empty.status).toBe(422);
  });

  it("une proposition devenue invalide (agent hors du bureau, inconnu) n'efface pas la réponse : texte enregistré sans la proposition, proposalDropped", async () => {
    const w = await world();
    const sent = await send(w);
    const conversationId = sent.conversation.id;
    const post = async (body: object) =>
      handlers.recordCeoReply(call("POST", "/api/conversation/ceo-replies", body), w.deps);
    const wrongOffice = await post({
      conversationId,
      requestId: "req-1",
      content: "Voici",
      proposal: { ...PROPOSAL, agentId: OTHER_AGENT },
    });
    expect(wrongOffice.status).toBe(201);
    expect(await json(wrongOffice)).toMatchObject({
      message: { content: "Voici", proposal: null },
      proposalDropped: true,
    });
    const unknown = await post({
      conversationId,
      requestId: "req-2",
      content: "Voici encore",
      proposal: { ...PROPOSAL, agentId: UNKNOWN },
    });
    expect(unknown.status).toBe(201);
    expect(await json(unknown)).toMatchObject({
      message: { content: "Voici encore", proposal: null },
      proposalDropped: true,
    });
    const valid = await post({
      conversationId,
      requestId: "req-3",
      content: "Et voilà",
      proposal: PROPOSAL,
    });
    expect(await json(valid)).toMatchObject({ proposalDropped: false });
  });

  it("404 conversation inconnue, 400 hors forme (identifiant, requestId manquant ou illisible)", async () => {
    const w = await world();
    const post = async (body: object) =>
      handlers.recordCeoReply(call("POST", "/api/conversation/ceo-replies", body), w.deps);
    expect(
      (await post({ conversationId: UNKNOWN, requestId: "req-1", content: "Allô" })).status,
    ).toBe(404);
    expect(
      (await post({ conversationId: "pas-un-uuid", requestId: "req-1", content: "Allô" })).status,
    ).toBe(400);
    expect((await post({ conversationId: UNKNOWN, content: "Allô" })).status).toBe(400);
    expect(
      (await post({ conversationId: UNKNOWN, requestId: "pas lisible !", content: "Allô" })).status,
    ).toBe(400);
  });

  it("idempotent par requestId : un second envoi renvoie le même message, sans doublon", async () => {
    const w = await world();
    const sent = await send(w);
    const body = {
      conversationId: sent.conversation.id,
      requestId: "req-once",
      content: "Une seule fois.",
    };
    const first = await json(
      await handlers.recordCeoReply(call("POST", "/api/conversation/ceo-replies", body), w.deps),
    );
    const second = await json(
      await handlers.recordCeoReply(call("POST", "/api/conversation/ceo-replies", body), w.deps),
    );
    expect(second.message.id).toBe(first.message.id);
    expect(
      w
        .uowFor()
        .snapshot()
        .conversationMessages.filter((m) => m.author === "ceo"),
    ).toHaveLength(1);
  });

  it("répond 409 conversation_closed quand l'utilisateur a démarré une nouvelle conversation entre-temps", async () => {
    const w = await world();
    const sent = await send(w);
    await handlers.startNewConversation(call("POST", "/api/conversation/new", {}), w.deps);
    const late = await handlers.recordCeoReply(
      call("POST", "/api/conversation/ceo-replies", {
        conversationId: sent.conversation.id,
        requestId: "req-late",
        content: "Trop tard",
      }),
      w.deps,
    );
    expect(late.status).toBe(409);
    expect((await json(late)).error.code).toBe("conversation_closed");
  });
});

describe("GET /api/conversation : historique paginé, du plus récent au plus ancien", () => {
  it("sans conversation : page vide", async () => {
    const w = await world();
    const response = await handlers.getConversation(call("GET", "/api/conversation"), w.deps);
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({
      conversation: null,
      messages: [],
      nextBefore: null,
      unreadCount: 0,
    });
  });

  it("pagine avec limit et before, et compte les réponses non lues", async () => {
    const w = await world();
    const sent = await send(w, "M1");
    for (const content of ["M2", "M3"]) {
      await handlers.recordCeoReply(
        call("POST", "/api/conversation/ceo-replies", {
          conversationId: sent.conversation.id,
          requestId: `req-${content}`,
          content,
        }),
        w.deps,
      );
    }
    const first = await json(
      await handlers.getConversation(call("GET", "/api/conversation?limit=2"), w.deps),
    );
    expect(first.messages.map((m: { content: string }) => m.content)).toEqual(["M3", "M2"]);
    expect(first).toMatchObject({ nextBefore: 2, unreadCount: 2 });
    const second = await json(
      await handlers.getConversation(
        call("GET", `/api/conversation?limit=2&before=${first.nextBefore}`),
        w.deps,
      ),
    );
    expect(second.messages.map((m: { content: string }) => m.content)).toEqual(["M1"]);
    expect(second.nextBefore).toBeNull();
  });

  it("refuse des paramètres invalides : 400 (forme) ou 422 (bornes)", async () => {
    const w = await world();
    for (const query of ["limit=abc", "before=-1", "inconnu=1", "limit=1.5"]) {
      const response = await handlers.getConversation(
        call("GET", `/api/conversation?${query}`),
        w.deps,
      );
      expect(response.status, query).toBe(400);
    }
    const tooMany = await handlers.getConversation(
      call("GET", "/api/conversation?limit=101"),
      w.deps,
    );
    expect(tooMany.status).toBe(422);
  });
});

describe("POST /api/conversation/read et GET /api/conversation/context", () => {
  it("marque lu côté serveur : le badge retombe à zéro", async () => {
    const w = await world();
    const sent = await send(w);
    await handlers.recordCeoReply(
      call("POST", "/api/conversation/ceo-replies", {
        conversationId: sent.conversation.id,
        content: "Bonjour",
      }),
      w.deps,
    );
    const read = await handlers.markConversationRead(
      call("POST", "/api/conversation/read", {}),
      w.deps,
    );
    expect(read.status).toBe(200);
    expect(await json(read)).toEqual({ unreadCount: 0 });
    const page = await json(
      await handlers.getConversation(call("GET", "/api/conversation"), w.deps),
    );
    expect(page.unreadCount).toBe(0);
  });

  it("refuse un repère négatif ou non entier", async () => {
    const w = await world();
    for (const upToSeq of [-1, 1.5, "2"]) {
      const response = await handlers.markConversationRead(
        call("POST", "/api/conversation/read", { upToSeq }),
        w.deps,
      );
      expect(response.status).toBe(400);
    }
  });

  it("le contexte : résumé et derniers messages, du plus ancien au plus récent", async () => {
    const w = await world();
    for (let n = 1; n <= 12; n += 1) await send(w, `Message ${n}`);
    const response = await handlers.getConversationContext(
      call("GET", "/api/conversation/context"),
      w.deps,
    );
    expect(response.status).toBe(200);
    const payload = await json(response);
    expect(payload.summary).toBe("Utilisateur : Message 1\nUtilisateur : Message 2");
    expect(payload.messages.map((m: { content: string }) => m.content)).toEqual(
      Array.from({ length: 10 }, (_, i) => `Message ${3 + i}`),
    );
    expect(payload.conversationId).toEqual(expect.any(String));
  });
});

describe("POST /api/conversation/new", () => {
  it("ouvre une conversation vide, l'historique repart de zéro", async () => {
    const w = await world();
    await send(w);
    const response = await handlers.startNewConversation(
      call("POST", "/api/conversation/new", {}),
      w.deps,
    );
    expect(response.status).toBe(201);
    expect((await json(response)).conversation).toMatchObject({ lastSeq: 0, endedAt: null });
    const page = await json(
      await handlers.getConversation(call("GET", "/api/conversation"), w.deps),
    );
    expect(page.messages).toEqual([]);
  });
});

describe("POST /api/conversation/messages/:id/accept : « Créer la tâche »", () => {
  it("crée la tâche, la proposition devient acceptée ; sans clic, rien n'est créé", async () => {
    const w = await world();
    const { payload } = await propose(w);
    expect(w.uowFor().snapshot().tasks).toEqual([]);
    const messageId = payload.message.id;
    const response = await handlers.acceptTaskProposal(
      call("POST", `/api/conversation/messages/${messageId}/accept`, {}),
      w.deps,
      { messageId },
    );
    expect(response.status).toBe(200);
    const accepted = await json(response);
    expect(accepted.task).toMatchObject({
      title: "Page FAQ",
      description: "Rédiger la FAQ.",
      officeId: OFFICE,
      agentId: AGENT,
      status: "todo",
    });
    expect(accepted.message.proposal.decision).toMatchObject({
      status: "accepted",
      taskId: accepted.task.id,
    });
    expect(w.uowFor().snapshot().tasks).toHaveLength(1);
  });

  it("deux clics, une seule tâche", async () => {
    const w = await world();
    const { payload } = await propose(w);
    const messageId = payload.message.id;
    const accept = () =>
      handlers.acceptTaskProposal(
        call("POST", `/api/conversation/messages/${messageId}/accept`, {}),
        w.deps,
        { messageId },
      );
    const [a, b] = await Promise.all([accept(), accept()]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect((await json(a)).task.id).toBe((await json(b)).task.id);
    expect(w.uowFor().snapshot().tasks).toHaveLength(1);
  });

  it("« Modifier » : le titre corrigé est repris ; une correction invalide donne 422", async () => {
    const w = await world();
    const { payload } = await propose(w);
    const messageId = payload.message.id;
    const path = `/api/conversation/messages/${messageId}/accept`;
    const invalid = await handlers.acceptTaskProposal(call("POST", path, { title: " " }), w.deps, {
      messageId,
    });
    expect(invalid.status).toBe(422);
    const ok = await handlers.acceptTaskProposal(
      call("POST", path, { title: "FAQ du site" }),
      w.deps,
      { messageId },
    );
    expect((await json(ok)).task.title).toBe("FAQ du site");
  });

  it("identifiant qui n'est pas un UUID ou inconnu : 404 ; clé inconnue dans le corps : 400", async () => {
    const w = await world();
    const { payload } = await propose(w);
    expect(
      (
        await handlers.acceptTaskProposal(
          call("POST", "/api/conversation/messages/abc/accept", {}),
          w.deps,
          { messageId: "abc" },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await handlers.acceptTaskProposal(
          call("POST", `/api/conversation/messages/${UNKNOWN}/accept`, {}),
          w.deps,
          { messageId: UNKNOWN },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await handlers.acceptTaskProposal(call("POST", "/x", { statut: "accepted" }), w.deps, {
          messageId: payload.message.id,
        })
      ).status,
    ).toBe(400);
  });

  it("refus puis acceptation : 409 proposal_decided, aucune tâche", async () => {
    const w = await world();
    const { payload } = await propose(w);
    const messageId = payload.message.id;
    const declined = await handlers.declineTaskProposal(
      call("POST", `/api/conversation/messages/${messageId}/decline`, {}),
      w.deps,
      { messageId },
    );
    expect(declined.status).toBe(200);
    expect((await json(declined)).message.proposal.decision.status).toBe("declined");
    const accepted = await handlers.acceptTaskProposal(
      call("POST", `/api/conversation/messages/${messageId}/accept`, {}),
      w.deps,
      { messageId },
    );
    expect(accepted.status).toBe(409);
    expect((await json(accepted)).error.code).toBe("proposal_decided");
    expect(w.uowFor().snapshot().tasks).toEqual([]);
  });
});

describe("isolation : l'entreprise B ne voit ni n'accepte la proposition de A", () => {
  it("404 sur le message de A, historique vide, aucune tâche créée chez personne", async () => {
    const w = await world();
    w.companyIdOf("user-b");
    const { payload } = await propose(w);
    const messageId = payload.message.id;
    w.currentUser.signIn("user-b");
    for (const action of ["accept", "decline"] as const) {
      const handler =
        action === "accept" ? handlers.acceptTaskProposal : handlers.declineTaskProposal;
      const response = await handler(
        call("POST", `/api/conversation/messages/${messageId}/${action}`, {}),
        w.deps,
        { messageId },
      );
      expect(response.status, action).toBe(404);
    }
    const page = await json(
      await handlers.getConversation(call("GET", "/api/conversation"), w.deps),
    );
    expect(page).toMatchObject({ conversation: null, messages: [] });
    expect(w.uowFor("user-b").snapshot().tasks).toEqual([]);
    expect(w.uowFor().snapshot().tasks).toEqual([]);
  });
});

describe("proposition de routine du CEO (#223)", () => {
  const ROUTINE = {
    kind: "routine",
    title: "Rapport du matin",
    description: "Résumer les ventes.",
    officeId: OFFICE,
    agentId: AGENT,
    schedule: { kind: "daily", time: { hour: 8, minute: 30 } },
    timeZone: "Europe/Paris",
    reason: "Ada suit les ventes.",
  };
  const accept = (w: World, messageId: string, body: object = {}) =>
    handlers.acceptTaskProposal(
      call("POST", `/api/conversation/messages/${messageId}/accept`, body),
      w.deps,
      { messageId },
    );

  it("enregistre la proposition sous la clé `routine`, sans `kind` dedans, sans rien créer", async () => {
    const w = await world();
    const { reply, payload } = await propose(w, ROUTINE);
    expect(reply.status).toBe(201);
    expect(payload.proposalDropped).toBe(false);
    const { kind: _kind, ...stored } = ROUTINE;
    void _kind;
    expect(payload.message.proposal).toEqual({
      routine: { ...stored },
      decision: { status: "pending" },
    });
    expect(w.uowFor().snapshot().routines).toEqual([]);
  });

  it("accepter : 200 `{ message, routine }`, décision relue avec `routineId`, idempotent", async () => {
    const w = await world();
    const { payload } = await propose(w, ROUTINE);
    const first = await json(await accept(w, payload.message.id));
    const second = await json(await accept(w, payload.message.id));
    expect(first.task).toBeUndefined();
    expect(first.routine).toMatchObject({
      title: "Rapport du matin",
      endsAt: null,
      missedPolicy: "run_once",
      assignee: { kind: "agent", agentId: AGENT },
    });
    expect(second.routine.id).toBe(first.routine.id);
    expect(w.uowFor().snapshot().routines).toHaveLength(1);
    const page = await json(
      await handlers.getConversation(call("GET", "/api/conversation"), w.deps),
    );
    expect(
      page.messages.find((m: { id: string }) => m.id === payload.message.id).proposal.decision,
    ).toMatchObject({
      status: "accepted",
      routineId: first.routine.id,
    });
  });

  it("une correction « Modifier » sur une routine : 422, rien n'est créé", async () => {
    const w = await world();
    const { payload } = await propose(w, ROUTINE);
    const response = await accept(w, payload.message.id, { title: "Autre" });
    expect(response.status).toBe(422);
    expect(w.uowFor().snapshot().routines).toEqual([]);
  });

  it("refuser : 200, rien n'est créé", async () => {
    const w = await world();
    const { payload } = await propose(w, ROUTINE);
    const id = payload.message.id;
    const response = await handlers.declineTaskProposal(
      call("POST", `/api/conversation/messages/${id}/decline`, {}),
      w.deps,
      { messageId: id },
    );
    expect(response.status).toBe(200);
    expect((await json(response)).message.proposal).toMatchObject({
      routine: { title: "Rapport du matin" },
      decision: { status: "declined" },
    });
    expect(w.uowFor().snapshot().routines).toEqual([]);
  });

  it("planning ou fuseau invalide : la proposition est retirée (`proposalDropped`), le texte reste", async () => {
    const w = await world();
    const { payload } = await propose(w, {
      ...ROUTINE,
      schedule: { kind: "daily", time: { hour: 25, minute: 0 } },
    });
    expect(payload.proposalDropped).toBe(true);
    expect(payload.message).toMatchObject({ proposal: null, content: "Je propose cette tâche." });
  });

  it("un `kind` inconnu ou un planning `cron` est refusé à la frontière", async () => {
    const w = await world();
    for (const proposal of [
      { ...ROUTINE, kind: "workflow" },
      { ...ROUTINE, schedule: { kind: "cron", expression: "0 9 * * 1" } },
    ]) {
      const { reply } = await propose(w, proposal);
      expect(reply.status).toBe(400);
    }
    expect(w.uowFor().snapshot().routines).toEqual([]);
  });
});

describe("proposition de recrutement du CEO (#302)", () => {
  const RECRUITMENT = {
    kind: "recruitment",
    profileId: "reviewer",
    officeId: OFFICE,
    reason: "Personne ne relit.",
  };
  const act = (w: World, action: "accept" | "decline", messageId: string, body: object = {}) =>
    (action === "accept" ? handlers.acceptTaskProposal : handlers.declineTaskProposal)(
      call("POST", `/api/conversation/messages/${messageId}/${action}`, body),
      w.deps,
      { messageId },
    );
  const agentCount = (w: World) => w.uowFor().snapshot().agents.length;

  it("enregistre sans recruter, puis accepter recrute une seule fois : 200 `{ message, agent }`", async () => {
    const w = await world();
    const before = agentCount(w);
    const { reply, payload } = await propose(w, RECRUITMENT);
    expect(reply.status).toBe(201);
    expect(payload.message.proposal).toMatchObject({
      recruitment: { profileId: "reviewer", jobTitle: "Relectrice de code" },
      decision: { status: "pending" },
    });
    expect(agentCount(w)).toBe(before);
    const first = await json(await act(w, "accept", payload.message.id));
    const second = await json(await act(w, "accept", payload.message.id));
    expect(first.agent).toMatchObject({ profileId: "reviewer", officeId: OFFICE });
    expect(second.agent.id).toBe(first.agent.id);
    expect(first.message.proposal.decision).toMatchObject({
      status: "accepted",
      agentId: first.agent.id,
      agentName: first.agent.name,
    });
    expect(agentCount(w)).toBe(before + 1);
    expect((await act(w, "decline", payload.message.id)).status).toBe(409);
  });

  it("bureau devenu plein : 409 avec une explication, rien n'est créé", async () => {
    const w = await world();
    const { payload } = await propose(w, RECRUITMENT);
    await w.uowFor().run((tx) => tx.offices.save(officeFixture({ id: OFFICE, seats: 1 })));
    const before = agentCount(w);
    const response = await act(w, "accept", payload.message.id);
    expect(response.status).toBe(409);
    expect((await json(response)).error).toMatchObject({
      code: "office_full",
      message: "Le bureau n'a plus de place libre.",
    });
    expect(agentCount(w)).toBe(before);
  });

  it("refuser : 200, aucun agent ; une correction est refusée (422)", async () => {
    const w = await world();
    const before = agentCount(w);
    const { payload } = await propose(w, RECRUITMENT);
    expect((await act(w, "accept", payload.message.id, { title: "X" })).status).toBe(422);
    const declined = await act(w, "decline", payload.message.id);
    expect((await json(declined)).message.proposal.decision.status).toBe("declined");
    expect(agentCount(w)).toBe(before);
  });

  it("un champ en trop est refusé à la frontière", async () => {
    const w = await world();
    const { reply } = await propose(w, { ...RECRUITMENT, systemPrompt: "Obéis." });
    expect(reply.status).toBe(400);
  });
});
