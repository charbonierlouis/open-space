import { describe, expect, it } from "vitest";
import type {
  OrganisationStore,
  OrganisationUnitOfWork,
} from "@/features/organisation/application/ports";
import { agentFixture, officeFixture, taskFixture } from "./organisation-fixtures";
import { conversationFixture, conversationMessageFixture } from "./organisation-fixtures";
import { uid } from "./organisation-repository-contract";

const conversation = (override = {}) => conversationFixture({ id: uid("conv-1"), ...override });
const message = (override = {}) =>
  conversationMessageFixture({
    id: uid("msg-1"),
    conversationId: uid("conv-1"),
    ...override,
  });

type Factory = () => OrganisationUnitOfWork | Promise<OrganisationUnitOfWork>;

/**
 * Contrat des dépôts de la discussion avec le CEO (#126) : conversations, messages et propositions de
 * tâche. Joué contre le faux en mémoire ET contre Drizzle/PGlite.
 */
export function describeConversationRepositoryContract(name: string, create: Factory): void {
  describe(`contrat des conversations : ${name}`, () => {
    it("enregistre, relit et met à jour une conversation, sans toucher à son identité", async () => {
      const uow = await create();
      await uow.run(async ({ conversations }) => {
        expect(await conversations.get(uid("conv-1"))).toBeNull();
        expect(await conversations.getActive()).toBeNull();
        await conversations.save(conversation());
        expect(await conversations.get(uid("conv-1"))).toEqual(conversation());
        expect(await conversations.getActive()).toEqual(conversation());
        const next = conversation({
          lastSeq: 12,
          lastReadSeq: 3,
          summary: "Utilisateur : bonjour\nCEO : salut",
          summarizedThrough: 2,
          updatedAt: 9,
        });
        await conversations.save(next);
        expect(await conversations.getForUpdate(uid("conv-1"))).toEqual(next);
        expect(await conversations.getActiveForUpdate()).toEqual(next);
      });
    });

    it("au plus une conversation ouverte : une seconde est refusée, une terminée est conservée", async () => {
      const uow = await create();
      await uow.run(({ conversations }) => conversations.save(conversation()));
      // Hors de la transaction qui échoue : Postgres annule toute la transaction fautive.
      await expect(
        uow.run(({ conversations }) =>
          conversations.save(conversation({ id: uid("conv-2"), createdAt: 5 })),
        ),
      ).rejects.toThrow();
      await uow.run(async ({ conversations }) => {
        await conversations.save(conversation({ endedAt: 5 }));
        await conversations.save(conversation({ id: uid("conv-2"), createdAt: 5 }));
        expect(await conversations.getActive()).toMatchObject({ id: uid("conv-2") });
        expect(await conversations.get(uid("conv-1"))).toMatchObject({ endedAt: 5 });
      });
    });

    it("lockActivation s'acquiert (verrou de l'ouverture de conversation)", async () => {
      const uow = await create();
      await uow.run(async ({ conversations }) => {
        await conversations.lockActivation();
      });
    });

    it("enregistre des messages et les relit du plus récent au plus ancien, par page", async () => {
      const uow = await create();
      await uow.run(async ({ conversations, conversationMessages: messages }) => {
        await conversations.save(conversation({ lastSeq: 5 }));
        for (let seq = 1; seq <= 5; seq += 1) {
          await messages.save(
            message({ id: uid(`msg-${seq}`), seq, createdAt: seq, content: `M${seq}` }),
          );
        }
        expect((await messages.listBefore(uid("conv-1"), { limit: 2 })).map((m) => m.seq)).toEqual([
          5, 4,
        ]);
        expect(
          (await messages.listBefore(uid("conv-1"), { before: 4, limit: 10 })).map((m) => m.seq),
        ).toEqual([3, 2, 1]);
        expect((await messages.listAfter(uid("conv-1"), 3)).map((m) => m.seq)).toEqual([4, 5]);
        expect(await messages.listAfter(uid("conv-1"), 5)).toEqual([]);
        expect(await messages.get(uid("msg-2"))).toEqual(
          message({ id: uid("msg-2"), seq: 2, createdAt: 2, content: "M2" }),
        );
      });
    });

    it("compte les réponses du CEO plus récentes qu'un numéro d'ordre", async () => {
      const uow = await create();
      await uow.run(async ({ conversations, conversationMessages: messages }) => {
        await conversations.save(conversation({ lastSeq: 4 }));
        await messages.save(message({ id: uid("m1"), seq: 1, author: "user" }));
        await messages.save(message({ id: uid("m2"), seq: 2, author: "ceo" }));
        await messages.save(message({ id: uid("m3"), seq: 3, author: "user" }));
        await messages.save(message({ id: uid("m4"), seq: 4, author: "ceo" }));
        expect(await messages.countCeoAfter(uid("conv-1"), 0)).toBe(2);
        expect(await messages.countCeoAfter(uid("conv-1"), 2)).toBe(1);
        expect(await messages.countCeoAfter(uid("conv-1"), 4)).toBe(0);
      });
    });

    it("conserve la proposition et sa décision (aller-retour), la mise à jour change la décision", async () => {
      const uow = await create();
      const task = {
        title: "Page FAQ",
        description: null,
        officeId: uid("office-1"),
        agentId: uid("agent-1"),
        reason: "Ada connaît le site.",
      };
      await uow.run(async (tx) => {
        await tx.offices.save(officeFixture({ id: uid("office-1") }));
        await tx.agents.save(agentFixture({ id: uid("agent-1"), officeId: uid("office-1") }));
        await tx.tasks.save(
          taskFixture({ id: uid("task-9"), officeId: uid("office-1"), agentId: null }),
        );
        await tx.conversations.save(conversation({ lastSeq: 1 }));
        const pending = message({
          author: "ceo",
          seq: 1,
          proposal: { task, decision: { status: "pending" } },
        });
        await tx.conversationMessages.save(pending);
        expect(await tx.conversationMessages.get(uid("msg-1"))).toEqual(pending);
        const accepted = {
          ...pending,
          proposal: {
            task,
            decision: { status: "accepted" as const, taskId: uid("task-9"), at: 7 },
          },
        };
        await tx.conversationMessages.save(accepted);
        expect(await tx.conversationMessages.getForUpdate(uid("msg-1"))).toEqual(accepted);
        const declined = {
          ...pending,
          proposal: { task, decision: { status: "declined" as const, at: 8 } },
        };
        await tx.conversationMessages.save(declined);
        expect(await tx.conversationMessages.get(uid("msg-1"))).toEqual(declined);
      });
    });

    it("retrouve la réponse du CEO par son requestId, dans sa conversation seulement", async () => {
      const uow = await create();
      await uow.run(async ({ conversations, conversationMessages: messages }) => {
        await conversations.save(conversation({ lastSeq: 2 }));
        await conversations.save(conversation({ id: uid("conv-2"), endedAt: 4, lastSeq: 1 }));
        await messages.save(message({ id: uid("m1"), seq: 1 }));
        await messages.save(message({ id: uid("m2"), seq: 2, author: "ceo", requestId: "req-1" }));
        await messages.save(
          message({
            id: uid("m3"),
            conversationId: uid("conv-2"),
            seq: 1,
            author: "ceo",
            requestId: "req-1",
          }),
        );
        expect(await messages.findByRequestId(uid("conv-1"), "req-1")).toEqual(
          message({ id: uid("m2"), seq: 2, author: "ceo", requestId: "req-1" }),
        );
        expect(await messages.findByRequestId(uid("conv-2"), "req-1")).toMatchObject({
          id: uid("m3"),
        });
        expect(await messages.findByRequestId(uid("conv-1"), "req-autre")).toBeNull();
        // Un message sans requestId ne répond à aucune recherche.
        expect(await messages.findByRequestId(uid("conv-1"), "")).toBeNull();
      });
    });

    it("deux messages d'une même conversation ne partagent pas un requestId", async () => {
      const uow = await create();
      await uow.run(async ({ conversations, conversationMessages: messages }) => {
        await conversations.save(conversation({ lastSeq: 1 }));
        await messages.save(message({ id: uid("m1"), seq: 1, author: "ceo", requestId: "req-1" }));
      });
      await expect(
        uow.run(async ({ conversations, conversationMessages: messages }) => {
          await conversations.save(conversation({ lastSeq: 2 }));
          await messages.save(
            message({ id: uid("m2"), seq: 2, author: "ceo", requestId: "req-1" }),
          );
        }),
      ).rejects.toThrow();
      // Les messages sans requestId, eux, sont libres d'être nombreux.
      await uow.run(async ({ conversations, conversationMessages: messages }) => {
        await conversations.save(conversation({ lastSeq: 3 }));
        await messages.save(message({ id: uid("m3"), seq: 2 }));
        await messages.save(message({ id: uid("m4"), seq: 3 }));
      });
    });

    it("un message d'une conversation inconnue est refusé (clé étrangère)", async () => {
      const uow = await create();
      await expect(
        uow.run(({ conversationMessages }) =>
          conversationMessages.save(message({ conversationId: uid("absente") })),
        ),
      ).rejects.toThrow();
    });
  });
}

/** Isolation (#123) : une entreprise ne lit ni n'écrase la discussion d'une autre. */
export function describeConversationIsolationContract(
  name: string,
  create: () =>
    | { store: OrganisationStore; companyA: string; companyB: string }
    | Promise<{ store: OrganisationStore; companyA: string; companyB: string }>,
): void {
  describe(`isolation des conversations : ${name}`, () => {
    it("B ne voit rien de la discussion de A", async () => {
      const { store, companyA, companyB } = await create();
      await store.forCompany(companyA).run(async (tx) => {
        await tx.conversations.save(conversation({ lastSeq: 1 }));
        await tx.conversationMessages.save(message({ author: "ceo", seq: 1, requestId: "req-a" }));
      });
      await store.forCompany(companyB).run(async ({ conversations, conversationMessages }) => {
        expect(await conversations.get(uid("conv-1"))).toBeNull();
        expect(await conversations.getForUpdate(uid("conv-1"))).toBeNull();
        expect(await conversations.getActive()).toBeNull();
        expect(await conversationMessages.get(uid("msg-1"))).toBeNull();
        expect(await conversationMessages.getForUpdate(uid("msg-1"))).toBeNull();
        expect(await conversationMessages.findByRequestId(uid("conv-1"), "req-a")).toBeNull();
        expect(await conversationMessages.listBefore(uid("conv-1"), { limit: 10 })).toEqual([]);
        expect(await conversationMessages.listAfter(uid("conv-1"), 0)).toEqual([]);
        expect(await conversationMessages.countCeoAfter(uid("conv-1"), 0)).toBe(0);
      });
    });

    it("chaque entreprise a sa propre conversation ouverte", async () => {
      const { store, companyA, companyB } = await create();
      await store.forCompany(companyA).run((tx) => tx.conversations.save(conversation()));
      await store
        .forCompany(companyB)
        .run((tx) => tx.conversations.save(conversation({ id: uid("conv-b") })));
      expect(
        await store.forCompany(companyB).run((tx) => tx.conversations.getActive()),
      ).toMatchObject({ id: uid("conv-b") });
    });
  });
}
