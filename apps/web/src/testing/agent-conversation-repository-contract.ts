import { describe, expect, it } from "vitest";
import type {
  OrganisationStore,
  OrganisationTransaction,
  OrganisationUnitOfWork,
} from "@/features/organisation/application/ports";
import type {
  AgentConversation,
  AgentMessage,
} from "@/features/organisation/domain/agent-conversation";
import { agentFixture, officeFixture } from "./organisation-fixtures";
import { uid } from "./organisation-repository-contract";

const AGENT = uid("agent-1");
const OTHER_AGENT = uid("agent-2");
const CONVERSATION = uid("aconv-1");

const conversation = (override: Partial<AgentConversation> = {}): AgentConversation => ({
  id: CONVERSATION,
  agentId: AGENT,
  endedAt: null,
  lastSeq: 0,
  summary: "",
  summarizedThrough: 0,
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

const message = (seq: number, override: Partial<AgentMessage> = {}): AgentMessage => ({
  id: uid(`amsg-${seq}`),
  conversationId: CONVERSATION,
  seq,
  author: "user",
  content: `M${seq}`,
  createdAt: seq,
  ...override,
});

async function hireAgents({ offices, agents }: OrganisationTransaction) {
  await offices.save(officeFixture({ id: uid("office-1") }));
  await agents.save(agentFixture({ id: AGENT, officeId: uid("office-1") }));
  await agents.save(agentFixture({ id: OTHER_AGENT, name: "Bo", officeId: uid("office-1") }));
}

type Factory = () => OrganisationUnitOfWork | Promise<OrganisationUnitOfWork>;

/**
 * Contrat du dépôt des discussions avec un agent (#403), joué contre le faux en mémoire ET contre
 * Drizzle/PGlite.
 */
export function describeAgentConversationRepositoryContract(name: string, create: Factory): void {
  async function prepared() {
    const uow = await create();
    await uow.run(hireAgents);
    return uow;
  }

  describe(`contrat des discussions avec un agent : ${name}`, () => {
    it("enregistre, relit et met à jour la conversation ouverte d'un agent", async () => {
      const uow = await prepared();
      await uow.run(async ({ agentConversations: repository }) => {
        expect(await repository.get(CONVERSATION)).toBeNull();
        expect(await repository.getActive(AGENT)).toBeNull();
        await repository.lockActivation(AGENT);
        await repository.save(conversation());
        expect(await repository.get(CONVERSATION)).toEqual(conversation());
        const next = conversation({
          lastSeq: 4,
          summary: "Résumé",
          summarizedThrough: 2,
          updatedAt: 9,
        });
        await repository.save(next);
        expect(await repository.getForUpdate(CONVERSATION)).toEqual(next);
        expect(await repository.getActive(AGENT)).toEqual(next);
        expect(await repository.getActiveForUpdate(AGENT)).toEqual(next);
        expect(await repository.getActive(OTHER_AGENT)).toBeNull();
        await repository.save({ ...next, endedAt: 10 });
        expect(await repository.getActive(AGENT)).toBeNull();
        expect(await repository.get(CONVERSATION)).toEqual({ ...next, endedAt: 10 });
      });
    });

    it("liste les conversations d'un seul agent, de la plus récente à la plus ancienne", async () => {
      const uow = await prepared();
      await uow.run(async ({ agentConversations: repository }) => {
        for (const at of [2, 3, 1]) {
          await repository.save(
            conversation({ id: uid(`aconv-${at}`), createdAt: at, endedAt: at }),
          );
        }
        await repository.save(
          conversation({ id: uid("aconv-other"), agentId: OTHER_AGENT, createdAt: 4 }),
        );
        const dates = async (query: { before?: number; limit: number }) =>
          (await repository.list(AGENT, query)).map((c) => c.createdAt);
        expect(await dates({ limit: 10 })).toEqual([3, 2, 1]);
        expect(await dates({ limit: 2 })).toEqual([3, 2]);
        expect(await dates({ before: 3, limit: 10 })).toEqual([2, 1]);
      });
    });

    it("relit les messages par page et dans l'ordre demandé", async () => {
      const uow = await prepared();
      await uow.run(async ({ agentConversations: repository }) => {
        await repository.save(conversation({ lastSeq: 5 }));
        for (const seq of [3, 1, 5, 2, 4]) await repository.saveMessage(message(seq));
        const before = async (query: { before?: number; limit: number }) =>
          (await repository.listMessagesBefore(CONVERSATION, query)).map((m) => m.seq);
        expect(await before({ limit: 2 })).toEqual([5, 4]);
        expect(await before({ before: 4, limit: 10 })).toEqual([3, 2, 1]);
        const after = await repository.listMessagesAfter(CONVERSATION, 3);
        expect(after).toEqual([message(4), message(5)]);
        expect(await repository.listMessagesAfter(CONVERSATION, 5)).toEqual([]);
      });
    });

    it("retrouve la réponse déjà enregistrée pour une demande", async () => {
      const uow = await prepared();
      const reply = message(2, { author: "agent", requestId: "req-1" });
      await uow.run(async ({ agentConversations: repository }) => {
        await repository.save(conversation({ lastSeq: 2 }));
        await repository.saveMessage(message(1));
        await repository.saveMessage(reply);
      });
      await uow.run(async ({ agentConversations: repository }) => {
        expect(await repository.findReply(CONVERSATION, "req-1")).toEqual(reply);
        expect(await repository.findReply(CONVERSATION, "req-2")).toBeNull();
        expect(await repository.findReply(uid("aconv-2"), "req-1")).toBeNull();
      });
    });

    it("supprime la conversation et ses messages, sans toucher aux autres", async () => {
      const uow = await prepared();
      await uow.run(async ({ agentConversations: repository }) => {
        await repository.save(conversation({ lastSeq: 1 }));
        await repository.saveMessage(message(1));
        await repository.save(conversation({ id: uid("aconv-2"), agentId: OTHER_AGENT }));
        await repository.saveMessage(message(2, { conversationId: uid("aconv-2") }));
      });
      await uow.run(({ agentConversations }) => agentConversations.delete(CONVERSATION));
      await uow.run(async ({ agentConversations: repository }) => {
        expect(await repository.get(CONVERSATION)).toBeNull();
        expect(await repository.listMessagesAfter(CONVERSATION, 0)).toEqual([]);
        expect(await repository.listMessagesAfter(uid("aconv-2"), 0)).toHaveLength(1);
      });
    });
  });
}

/** Cloisonnement par entreprise des discussions avec un agent. */
export function describeAgentConversationIsolationContract(
  name: string,
  create: () =>
    | { store: OrganisationStore; companyA: string; companyB: string }
    | Promise<{ store: OrganisationStore; companyA: string; companyB: string }>,
): void {
  describe(`isolation des discussions avec un agent : ${name}`, () => {
    it("B ne lit ni ne supprime la discussion de A", async () => {
      const { store, companyA, companyB } = await create();
      await store.forCompany(companyA).run(async (tx) => {
        await hireAgents(tx);
        await tx.agentConversations.save(conversation({ lastSeq: 1 }));
        await tx.agentConversations.saveMessage(message(1, { requestId: "req-a" }));
      });
      await store.forCompany(companyB).run(async ({ agentConversations: repository }) => {
        expect(await repository.get(CONVERSATION)).toBeNull();
        expect(await repository.getForUpdate(CONVERSATION)).toBeNull();
        expect(await repository.getActive(AGENT)).toBeNull();
        expect(await repository.getActiveForUpdate(AGENT)).toBeNull();
        expect(await repository.list(AGENT, { limit: 10 })).toEqual([]);
        expect(await repository.findReply(CONVERSATION, "req-a")).toBeNull();
        expect(await repository.listMessagesBefore(CONVERSATION, { limit: 10 })).toEqual([]);
        expect(await repository.listMessagesAfter(CONVERSATION, 0)).toEqual([]);
        await repository.delete(CONVERSATION);
      });
      await store.forCompany(companyA).run(async ({ agentConversations: repository }) => {
        expect(await repository.get(CONVERSATION)).not.toBeNull();
        expect(await repository.listMessagesAfter(CONVERSATION, 0)).toHaveLength(1);
      });
    });
  });
}
