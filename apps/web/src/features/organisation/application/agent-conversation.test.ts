import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { CONTEXT_WINDOW_MESSAGES } from "../domain/conversation-context";
import {
  DeleteAgentConversation,
  GetAgentChatContext,
  GetAgentConversation,
  ListAgentConversations,
  RecordAgentChatMessage,
  RecordAgentChatReply,
  StartNewAgentConversation,
} from "./agent-conversation";

const setup = async () => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [
      officeFixture(),
      officeFixture({ id: "office-2", slot: { x: 1, y: 0 }, workingDirectory: "" }),
    ],
    agents: [
      agentFixture({ systemPrompt: "Tu es {{nom}}." }),
      agentFixture({ id: "other", name: "Zoé" }),
      agentFixture({ id: "sans-projet", name: "Max", officeId: "office-2" }),
      agentFixture({ id: "boss", name: "CEO", kind: "ceo" }),
    ],
  });
  return {
    world,
    send: new RecordAgentChatMessage(...world.deps),
    reply: new RecordAgentChatReply(...world.deps),
    start: new StartNewAgentConversation(...world.deps),
    remove: new DeleteAgentConversation(world.uow),
    read: new GetAgentConversation(world.uow),
    list: new ListAgentConversations(world.uow),
    context: new GetAgentChatContext(world.uow),
  };
};

const value = <T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
};

describe("conversations avec un agent", () => {
  it("ouvre la conversation au premier message et enregistre la réponse une seule fois", async () => {
    const w = await setup();
    const { conversation } = value(
      await w.send.execute({ agentId: "agent-1", content: " Salut " }),
    );
    const draft = {
      agentId: "agent-1",
      conversationId: conversation.id,
      requestId: "r1",
      content: "Bonjour",
    };
    const first = value(await w.reply.execute(draft));
    const again = value(await w.reply.execute(draft));
    expect(again.message.id).toBe(first.message.id);
    const page = value(await w.read.execute({ agentId: "agent-1" }));
    expect(page.messages.map((m) => [m.author, m.content])).toEqual([
      ["user", "Salut"],
      ["agent", "Bonjour"],
    ]);
  });

  it("une seule conversation ouverte malgré deux premiers messages simultanés", async () => {
    const w = await setup();
    await Promise.all([
      w.send.execute({ agentId: "agent-1", content: "A" }),
      w.send.execute({ agentId: "agent-1", content: "B" }),
    ]);
    expect(value(await w.list.execute({ agentId: "agent-1" })).conversations).toHaveLength(1);
    expect(value(await w.read.execute({ agentId: "agent-1" })).messages).toHaveLength(2);
  });

  it("efface les conversations quand l'agent est renvoyé", async () => {
    const w = await setup();
    value(await w.send.execute({ agentId: "agent-1", content: "A" }));
    await w.world.uow.run((tx) => tx.agents.delete("agent-1"));
    await w.world.put({ agents: [agentFixture()] });
    expect(value(await w.list.execute({ agentId: "agent-1" })).conversations).toEqual([]);
  });

  it.each(["", "   ", "a".repeat(2_001)])("refuse le message hors bornes (%#)", async (content) => {
    const w = await setup();
    expect(await w.send.execute({ agentId: "agent-1", content })).toMatchObject({ ok: false });
    expect(value(await w.read.execute({ agentId: "agent-1" })).conversation).toBeNull();
  });

  it("refuse le CEO et un agent inconnu", async () => {
    const w = await setup();
    expect(await w.send.execute({ agentId: "boss", content: "x" })).toMatchObject({ ok: false });
    expect(await w.context.execute({ agentId: "inconnu" })).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });

  it("ne laisse ni lire, ni compléter, ni supprimer la conversation d'un autre agent", async () => {
    const w = await setup();
    const { conversation } = value(await w.send.execute({ agentId: "agent-1", content: "secret" }));
    const foreign = { agentId: "other", conversationId: conversation.id };
    const notFound = { ok: false, error: { code: "not_found" } };
    expect(await w.read.execute(foreign)).toMatchObject(notFound);
    expect(await w.remove.execute(foreign)).toMatchObject(notFound);
    expect(await w.reply.execute({ ...foreign, requestId: "r", content: "x" })).toMatchObject(
      notFound,
    );
    expect(JSON.stringify(value(await w.context.execute({ agentId: "other" })))).not.toContain(
      "secret",
    );
  });

  it("repart de zéro, garde l'ancienne consultable, et permet de la supprimer", async () => {
    const w = await setup();
    const { conversation } = value(await w.send.execute({ agentId: "agent-1", content: "un" }));
    const fresh = value(await w.start.execute({ agentId: "agent-1" }));
    expect(fresh.id).not.toBe(conversation.id);
    expect(value(await w.start.execute({ agentId: "agent-1" })).id).toBe(fresh.id);
    expect(value(await w.context.execute({ agentId: "agent-1" })).history).toEqual([]);
    expect(value(await w.list.execute({ agentId: "agent-1" })).conversations).toHaveLength(2);
    const old = { agentId: "agent-1", conversationId: conversation.id };
    expect(value(await w.read.execute(old)).messages).toHaveLength(1);
    expect(await w.reply.execute({ ...old, requestId: "tard", content: "x" })).toMatchObject({
      ok: false,
      error: { code: "conversation_closed" },
    });
    value(await w.remove.execute(old));
    expect(value(await w.list.execute({ agentId: "agent-1" })).conversations).toHaveLength(1);
  });

  it("construit le contexte : profil, bureau, ses seules tâches, résumé et 10 derniers messages", async () => {
    const w = await setup();
    await w.world.put({
      tasks: [
        taskFixture({ id: "t1", title: "Sienne", status: "done", result: "r".repeat(3_000) }),
        taskFixture({ id: "t2", title: "Celle de Zoé", agentId: "other" }),
      ],
    });
    for (let i = 0; i < CONTEXT_WINDOW_MESSAGES + 2; i++) {
      value(await w.send.execute({ agentId: "agent-1", content: `message ${i}` }));
    }
    const context = value(await w.context.execute({ agentId: "agent-1" }));
    expect(context.agent).toMatchObject({ instructions: `Tu es ${context.agent.name}.` });
    expect(context.tasks).toEqual([{ title: "Sienne", status: "done", result: "r".repeat(1_000) }]);
    expect(context.history).toHaveLength(CONTEXT_WINDOW_MESSAGES);
    expect(context.history.at(-1)).toEqual({ author: "user", text: "message 11" });
    expect(context.summary).toContain("Utilisateur : message 0");
    expect(context.workingDirectory).toBe(officeFixture().workingDirectory);
  });

  it("refuse le contexte d'un agent dont le bureau n'a pas de projet", async () => {
    const w = await setup();
    expect(await w.context.execute({ agentId: "sans-projet" })).toMatchObject({
      ok: false,
      error: { code: "office_without_project" },
    });
  });
});
