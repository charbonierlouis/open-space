import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { countDistributedToday } from "../domain/ceo-activity";
import { USER_CHOICE_REASON } from "../domain/ceo-decision";
import { CONTEXT_WINDOW_MESSAGES } from "../domain/conversation-context";
import type { TaskProposalDraft } from "../domain/task-proposal";
import { AcceptMessageProposal } from "./accept-message-proposal";
import { DeclineTaskProposal } from "./decline-task-proposal";
import { GetConversationContext } from "./get-conversation-context";
import { ListConversationMessages, MAX_CONVERSATION_PAGE } from "./list-conversation-messages";
import { MarkConversationRead } from "./mark-conversation-read";
import { RecordCeoReply, type CeoReplyInput } from "./record-ceo-reply";
import { RecordUserMessage } from "./record-user-message";
import { StartNewConversation } from "./start-new-conversation";

const PROPOSAL = {
  title: "Page FAQ",
  description: "Rédiger la FAQ.",
  officeId: "office-1",
  agentId: "agent-1",
  reason: "Ada connaît le site.",
};

const setup = async () => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
    agents: [agentFixture(), agentFixture({ id: "other", officeId: "office-2" })],
  });
  const user = new RecordUserMessage(...world.deps);
  const recordReply = new RecordCeoReply(...world.deps);
  // Chaque réponse porte son propre requestId, sauf quand le test en impose un (idempotence).
  let requestCounter = 0;
  const ceo = {
    execute: (input: Omit<CeoReplyInput, "requestId"> & { requestId?: string }) =>
      recordReply.execute({ requestId: `req-${(requestCounter += 1)}`, ...input }),
  };
  const accept = new AcceptMessageProposal(...world.deps);
  const decline = new DeclineTaskProposal(world.uow, world.clock);
  return { world, user, ceo, accept, decline };
};

type World = Awaited<ReturnType<typeof setup>>;

/** Un échange complet : le message de l'utilisateur puis la réponse du CEO avec sa proposition. */
async function proposeTask(w: World, proposal: TaskProposalDraft = PROPOSAL) {
  const sent = await w.user.execute({ content: "Il faudrait une page FAQ" });
  if (!sent.ok) throw new Error(sent.error.message);
  const reply = await w.ceo.execute({
    conversationId: sent.value.conversation.id,
    content: "Je propose cette tâche.",
    proposal,
  });
  if (!reply.ok) throw new Error(reply.error.message);
  return reply.value.message;
}

describe("RecordUserMessage", () => {
  it("ouvre la conversation au premier message", async () => {
    const { world, user } = await setup();
    const result = await user.execute({ content: " Où en est l'équipe ? " });
    expect(result).toMatchObject({
      ok: true,
      value: {
        conversation: { id: "id-1", lastSeq: 1, endedAt: null },
        message: { id: "id-2", seq: 1, author: "user", content: "Où en est l'équipe ?" },
      },
    });
    expect(world.uow.snapshot().conversations).toHaveLength(1);
    expect(world.uow.snapshot().conversationMessages).toHaveLength(1);
  });

  it("écrit à la suite dans la même conversation", async () => {
    const { world, user } = await setup();
    await user.execute({ content: "Un" });
    await user.execute({ content: "Deux" });
    const { conversations, conversationMessages } = world.uow.snapshot();
    expect(conversations).toHaveLength(1);
    expect(conversationMessages.map((m) => [m.seq, m.content])).toEqual([
      [1, "Un"],
      [2, "Deux"],
    ]);
  });

  it("deux premiers messages simultanés n'ouvrent qu'une conversation", async () => {
    const { world, user } = await setup();
    await Promise.all([user.execute({ content: "A" }), user.execute({ content: "B" })]);
    const { conversations, conversationMessages } = world.uow.snapshot();
    expect(conversations).toHaveLength(1);
    expect(conversationMessages.map((m) => m.seq).sort()).toEqual([1, 2]);
  });

  it("refuse un message vide sans rien écrire", async () => {
    const { world, user } = await setup();
    expect(await user.execute({ content: "  " })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "content" },
    });
    expect(world.uow.snapshot().conversations).toEqual([]);
  });

  it("résume les plus anciens messages quand la fenêtre est dépassée", async () => {
    const { world, user } = await setup();
    for (let n = 1; n <= CONTEXT_WINDOW_MESSAGES + 2; n += 1) {
      await user.execute({ content: `Message ${n}` });
    }
    const [conversation] = world.uow.snapshot().conversations;
    expect(conversation).toMatchObject({
      summarizedThrough: 2,
      summary: "Utilisateur : Message 1\nUtilisateur : Message 2",
    });
  });
});

describe("RecordCeoReply", () => {
  it("enregistre la réponse avec une proposition en attente, sans créer de tâche", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    expect(message).toMatchObject({
      author: "ceo",
      seq: 2,
      proposal: { task: PROPOSAL, decision: { status: "pending" } },
    });
    expect(w.world.uow.snapshot().tasks).toEqual([]);
  });

  it("enregistre une réponse sans proposition", async () => {
    const { user, ceo } = await setup();
    const sent = await user.execute({ content: "Salut" });
    if (!sent.ok) throw new Error("attendu");
    expect(
      await ceo.execute({ conversationId: sent.value.conversation.id, content: "Bonjour !" }),
    ).toMatchObject({ ok: true, value: { message: { proposal: null } } });
  });

  it("une proposition devenue invalide n'efface pas la réponse : le texte est enregistré sans la proposition", async () => {
    const { world, user, ceo } = await setup();
    const sent = await user.execute({ content: "Salut" });
    if (!sent.ok) throw new Error("attendu");
    const conversationId = sent.value.conversation.id;
    for (const [content, proposal] of [
      ["Agent d'un autre bureau", { ...PROPOSAL, agentId: "other" }],
      ["Agent congédié", { ...PROPOSAL, agentId: "absent" }],
      ["Bureau fermé", { ...PROPOSAL, officeId: "absent" }],
    ] as const) {
      expect(await ceo.execute({ conversationId, content, proposal })).toMatchObject({
        ok: true,
        value: { message: { author: "ceo", content, proposal: null }, proposalDropped: true },
      });
    }
    expect(world.uow.snapshot().conversationMessages).toHaveLength(4);
    expect(world.uow.snapshot().tasks).toEqual([]);
  });

  it("une proposition valide n'est pas signalée comme retirée", async () => {
    const { user, ceo } = await setup();
    const sent = await user.execute({ content: "Salut" });
    if (!sent.ok) throw new Error("attendu");
    expect(
      await ceo.execute({
        conversationId: sent.value.conversation.id,
        content: "Voici",
        proposal: PROPOSAL,
      }),
    ).toMatchObject({ ok: true, value: { proposalDropped: false } });
  });

  it("sans texte et à la proposition invalide : un texte fixe est enregistré (jamais de message vide ni de réponse perdue)", async () => {
    const { user, ceo } = await setup();
    const sent = await user.execute({ content: "Salut" });
    if (!sent.ok) throw new Error("attendu");
    const result = await ceo.execute({
      conversationId: sent.value.conversation.id,
      content: "",
      proposal: { ...PROPOSAL, agentId: "absent" },
    });
    expect(result).toMatchObject({
      ok: true,
      value: {
        message: { content: "Ma proposition de tâche n'est plus valable.", proposal: null },
        proposalDropped: false,
      },
    });
  });

  it("sans texte et sans proposition : refusé (content)", async () => {
    const { user, ceo } = await setup();
    const sent = await user.execute({ content: "Salut" });
    if (!sent.ok) throw new Error("attendu");
    expect(
      await ceo.execute({ conversationId: sent.value.conversation.id, content: " " }),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "content" } });
  });

  it("idempotent par requestId : le second envoi renvoie le même message, sans doublon ni nouvelle proposition", async () => {
    const { world, user, ceo } = await setup();
    const sent = await user.execute({ content: "Salut" });
    if (!sent.ok) throw new Error("attendu");
    const conversationId = sent.value.conversation.id;
    const first = await ceo.execute({
      conversationId,
      requestId: "req-x",
      content: "Voici",
      proposal: PROPOSAL,
    });
    const second = await ceo.execute({
      conversationId,
      requestId: "req-x",
      content: "Voici",
      proposal: PROPOSAL,
    });
    if (!first.ok || !second.ok) throw new Error("attendu");
    expect(second.value.message).toEqual(first.value.message);
    expect(second.value.conversation.lastSeq).toBe(2);
    expect(world.uow.snapshot().conversationMessages).toHaveLength(2);
    const other = await ceo.execute({ conversationId, requestId: "req-y", content: "Autre" });
    expect(other).toMatchObject({ ok: true, value: { message: { seq: 3 } } });
  });

  it("refuse une conversation inconnue (not_found) ou terminée (conversation_closed)", async () => {
    const w = await setup();
    expect(await w.ceo.execute({ conversationId: "absente", content: "Allô" })).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    const sent = await w.user.execute({ content: "Salut" });
    if (!sent.ok) throw new Error("attendu");
    await new StartNewConversation(...w.world.deps).execute();
    expect(
      await w.ceo.execute({ conversationId: sent.value.conversation.id, content: "Tard" }),
    ).toMatchObject({ ok: false, error: { code: "conversation_closed" } });
  });
});

describe("StartNewConversation", () => {
  it("termine la conversation en cours et en ouvre une vide, l'ancienne est conservée", async () => {
    const w = await setup();
    const sent = await w.user.execute({ content: "Salut" });
    if (!sent.ok) throw new Error("attendu");
    const fresh = await new StartNewConversation(...w.world.deps).execute();
    expect(fresh).toMatchObject({ ok: true, value: { lastSeq: 0, endedAt: null } });
    const { conversations, conversationMessages } = w.world.uow.snapshot();
    expect(conversations).toHaveLength(2);
    expect(conversations.filter((c) => c.endedAt === null)).toHaveLength(1);
    expect(conversationMessages).toHaveLength(1);
    const context = await new GetConversationContext(w.world.uow).execute();
    expect(context).toMatchObject({ ok: true, value: { summary: null, messages: [] } });
  });

  it("ne multiplie pas les conversations vides : la conversation vide en cours est renvoyée", async () => {
    const w = await setup();
    const start = new StartNewConversation(...w.world.deps);
    const first = await start.execute();
    const second = await start.execute();
    expect(first.ok && second.ok && first.value.id === second.value.id).toBe(true);
    expect(w.world.uow.snapshot().conversations).toHaveLength(1);
  });
});

describe("ListConversationMessages : historique paginé, du plus récent au plus ancien", () => {
  it("sans conversation : page vide", async () => {
    const { world } = await setup();
    expect(await new ListConversationMessages(world.uow).execute({})).toEqual({
      ok: true,
      value: { conversation: null, messages: [], nextBefore: null, unreadCount: 0 },
    });
  });

  it("pagine par numéro d'ordre : `before` renvoie les messages plus anciens", async () => {
    const { world, user } = await setup();
    for (let n = 1; n <= 5; n += 1) await user.execute({ content: `M${n}` });
    const list = new ListConversationMessages(world.uow);
    const first = await list.execute({ limit: 2 });
    expect(first).toMatchObject({ ok: true, value: { nextBefore: 4 } });
    if (!first.ok) throw new Error("attendu");
    expect(first.value.messages.map((m) => m.content)).toEqual(["M5", "M4"]);
    const second = await list.execute({ limit: 2, before: first.value.nextBefore! });
    if (!second.ok) throw new Error("attendu");
    expect(second.value.messages.map((m) => m.content)).toEqual(["M3", "M2"]);
    const last = await list.execute({ limit: 2, before: second.value.nextBefore! });
    expect(last).toMatchObject({ ok: true, value: { nextBefore: null } });
    if (!last.ok) throw new Error("attendu");
    expect(last.value.messages.map((m) => m.content)).toEqual(["M1"]);
  });

  it("ne montre que la conversation en cours", async () => {
    const w = await setup();
    await w.user.execute({ content: "Ancien" });
    await new StartNewConversation(...w.world.deps).execute();
    await w.user.execute({ content: "Récent" });
    const page = await new ListConversationMessages(w.world.uow).execute({});
    if (!page.ok) throw new Error("attendu");
    expect(page.value.messages.map((m) => m.content)).toEqual(["Récent"]);
  });

  it("refuse une taille de page hors bornes", async () => {
    const { world } = await setup();
    const list = new ListConversationMessages(world.uow);
    for (const limit of [0, -1, 1.5, MAX_CONVERSATION_PAGE + 1]) {
      expect(await list.execute({ limit })).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "limit" },
      });
    }
  });

  it("compte les réponses du CEO non lues, pas les messages de l'utilisateur", async () => {
    const w = await setup();
    const sent = await w.user.execute({ content: "Salut" });
    if (!sent.ok) throw new Error("attendu");
    const conversationId = sent.value.conversation.id;
    await w.ceo.execute({ conversationId, content: "Bonjour" });
    await w.ceo.execute({ conversationId, content: "Autre chose ?" });
    const list = new ListConversationMessages(w.world.uow);
    expect(await list.execute({})).toMatchObject({ ok: true, value: { unreadCount: 2 } });
    expect(await new MarkConversationRead(w.world.uow, w.world.clock).execute({})).toEqual({
      ok: true,
      value: { unreadCount: 0 },
    });
    expect(await list.execute({})).toMatchObject({ ok: true, value: { unreadCount: 0 } });
    await w.ceo.execute({ conversationId, content: "Nouveau" });
    expect(await list.execute({})).toMatchObject({ ok: true, value: { unreadCount: 1 } });
  });
});

describe("MarkConversationRead", () => {
  it("sans conversation : rien à lire, aucune erreur", async () => {
    const { world } = await setup();
    expect(await new MarkConversationRead(world.uow, world.clock).execute({})).toEqual({
      ok: true,
      value: { unreadCount: 0 },
    });
  });

  it("jusqu'à un numéro d'ordre : les réponses plus récentes restent non lues", async () => {
    const w = await setup();
    const sent = await w.user.execute({ content: "Salut" });
    if (!sent.ok) throw new Error("attendu");
    const conversationId = sent.value.conversation.id;
    await w.ceo.execute({ conversationId, content: "R1" }); // seq 2
    await w.ceo.execute({ conversationId, content: "R2" }); // seq 3
    expect(
      await new MarkConversationRead(w.world.uow, w.world.clock).execute({ upToSeq: 2 }),
    ).toEqual({ ok: true, value: { unreadCount: 1 } });
  });
});

describe("GetConversationContext : ce que reçoit le CEO à chaque message", () => {
  it("le résumé des anciens messages et les N derniers, du plus ancien au plus récent", async () => {
    const { world, user } = await setup();
    for (let n = 1; n <= 14; n += 1) await user.execute({ content: `Message ${n}` });
    const context = await new GetConversationContext(world.uow).execute();
    if (!context.ok) throw new Error("attendu");
    expect(context.value.summary).toContain("Utilisateur : Message 4");
    expect(context.value.summary).not.toContain("Message 5");
    expect(context.value.messages.map((m) => m.content)).toEqual(
      Array.from({ length: CONTEXT_WINDOW_MESSAGES }, (_, i) => `Message ${5 + i}`),
    );
    expect(context.value.conversationId).toBe("id-1");
  });

  it("sans conversation : contexte vide", async () => {
    const { world } = await setup();
    expect(await new GetConversationContext(world.uow).execute()).toEqual({
      ok: true,
      value: { conversationId: null, summary: null, messages: [] },
    });
  });
});

describe("AcceptMessageProposal : « Créer la tâche »", () => {
  it("crée la tâche par le cas d'usage de création et garde son identifiant dans la proposition", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    const result = await w.accept.execute({ messageId: message.id });
    expect(result).toMatchObject({
      ok: true,
      value: {
        task: {
          title: "Page FAQ",
          description: "Rédiger la FAQ.",
          officeId: "office-1",
          agentId: "agent-1",
          status: "todo",
        },
        message: { proposal: { decision: { status: "accepted" } } },
      },
    });
    const { tasks, activity, conversationMessages } = w.world.uow.snapshot();
    expect(tasks).toHaveLength(1);
    expect(activity.map((e) => e.kind)).toEqual(["task.created", "task.assigned"]);
    expect(conversationMessages.find((m) => m.id === message.id)?.proposal).toMatchObject({
      decision: { status: "accepted", taskId: tasks[0]!.id },
    });
  });

  it("compte la tâche acceptée parmi celles confiées via le CEO aujourd'hui (#254)", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    await w.accept.execute({ messageId: message.id });
    const { tasks } = w.world.uow.snapshot();
    const [task] = tasks;
    expect(task?.ceoDecision).toEqual({
      agentId: "agent-1",
      reason: "Ada connaît le site.",
      reformulatedPrompt: null,
      source: "ceo",
      decidedAt: task!.createdAt,
    });
    expect(countDistributedToday(tasks, task!.createdAt)).toBe(1);
  });

  it("agent changé avant de créer : la décision est attribuée à l'utilisateur", async () => {
    const w = await setup();
    await w.world.put({ agents: [agentFixture({ id: "bea", name: "Béa" })] });
    const message = await proposeTask(w);
    await w.accept.execute({ messageId: message.id, overrides: { agentId: "bea" } });
    expect(w.world.uow.snapshot().tasks[0]?.ceoDecision).toMatchObject({
      agentId: "bea",
      reason: USER_CHOICE_REASON,
      source: "user",
    });
  });

  it("agent retiré avant de créer : la tâche n'est confiée à personne, sans décision", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    await w.accept.execute({ messageId: message.id, overrides: { agentId: null } });
    expect(w.world.uow.snapshot().tasks[0]).toMatchObject({ agentId: null, ceoDecision: null });
  });

  it("accepter deux fois ne crée qu'une tâche et renvoie la même", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    const first = await w.accept.execute({ messageId: message.id });
    const second = await w.accept.execute({ messageId: message.id });
    expect(
      first.ok &&
        second.ok &&
        "task" in first.value &&
        "task" in second.value &&
        first.value.task?.id === second.value.task?.id,
    ).toBe(true);
    expect(w.world.uow.snapshot().tasks).toHaveLength(1);
  });

  it("deux acceptations simultanées ne créent qu'une tâche (verrou de la proposition)", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    const results = await Promise.all([
      w.accept.execute({ messageId: message.id }),
      w.accept.execute({ messageId: message.id }),
      w.accept.execute({ messageId: message.id }),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(w.world.uow.snapshot().tasks).toHaveLength(1);
    expect(w.world.uow.snapshot().activity.filter((e) => e.kind === "task.created")).toHaveLength(
      1,
    );
  });

  it("« Modifier » : le titre, la description ou l'agent corrigés par l'utilisateur sont repris", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    const result = await w.accept.execute({
      messageId: message.id,
      overrides: { title: "FAQ du site", description: "Courte." },
    });
    expect(result).toMatchObject({
      ok: true,
      value: { task: { title: "FAQ du site", description: "Courte.", agentId: "agent-1" } },
    });
  });

  it("une correction invalide est refusée et la proposition reste en attente", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    expect(
      await w.accept.execute({ messageId: message.id, overrides: { title: "   " } }),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "title" } });
    const { tasks, conversationMessages } = w.world.uow.snapshot();
    expect(tasks).toEqual([]);
    expect(conversationMessages.find((m) => m.id === message.id)?.proposal?.decision).toEqual({
      status: "pending",
    });
  });

  it("l'agent congédié depuis la proposition : refus, rien de créé, la proposition reste en attente", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    await w.world.uow.run((tx) => tx.agents.delete("agent-1"));
    expect(await w.accept.execute({ messageId: message.id })).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "agentId" },
    });
    const { tasks, conversationMessages } = w.world.uow.snapshot();
    expect(tasks).toEqual([]);
    expect(conversationMessages.find((m) => m.id === message.id)?.proposal?.decision.status).toBe(
      "pending",
    );
  });

  it("refuse une proposition déjà refusée (proposal_decided), un message sans proposition, un inconnu", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    await w.decline.execute({ messageId: message.id });
    expect(await w.accept.execute({ messageId: message.id })).toMatchObject({
      ok: false,
      error: { code: "proposal_decided" },
    });
    expect(w.world.uow.snapshot().tasks).toEqual([]);
    const sent = await w.user.execute({ content: "Simple message" });
    if (!sent.ok) throw new Error("attendu");
    expect(await w.accept.execute({ messageId: sent.value.message.id })).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(await w.accept.execute({ messageId: "absent" })).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });
});

describe("DeclineTaskProposal : « Non merci »", () => {
  it("refuse la proposition sans créer de tâche, et refuser de nouveau est sans effet", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    const first = await w.decline.execute({ messageId: message.id });
    expect(first).toMatchObject({
      ok: true,
      value: { proposal: { decision: { status: "declined" } } },
    });
    expect(await w.decline.execute({ messageId: message.id })).toEqual(first);
    expect(w.world.uow.snapshot().tasks).toEqual([]);
  });

  it("refuse de revenir sur une proposition acceptée", async () => {
    const w = await setup();
    const message = await proposeTask(w);
    await w.accept.execute({ messageId: message.id });
    expect(await w.decline.execute({ messageId: message.id })).toMatchObject({
      ok: false,
      error: { code: "proposal_decided" },
    });
  });

  it("message inconnu ou sans proposition : not_found", async () => {
    const w = await setup();
    expect(await w.decline.execute({ messageId: "absent" })).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });
});
