import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { LAPSED_RECRUITMENT_PROPOSAL_TEXT } from "../domain/conversation";
import { AcceptMessageProposal } from "./accept-message-proposal";
import { DeclineTaskProposal } from "./decline-task-proposal";
import { RecordCeoReply, type RecruitmentProposalDraftInput } from "./record-ceo-reply";
import { RecordUserMessage } from "./record-user-message";

const RECRUITMENT: RecruitmentProposalDraftInput = {
  kind: "recruitment",
  profileId: "reviewer",
  officeId: "office-1",
  reason: "Personne ne relit le code.",
};

const setup = async () => {
  const world = createOrganisationWorld();
  await world.put({ offices: [officeFixture({ seats: 2 })], agents: [agentFixture()] });
  return {
    world,
    user: new RecordUserMessage(...world.deps),
    record: new RecordCeoReply(...world.deps),
    accept: new AcceptMessageProposal(...world.deps),
    decline: new DeclineTaskProposal(world.uow, world.clock),
  };
};
type World = Awaited<ReturnType<typeof setup>>;

async function propose(w: World, proposal = RECRUITMENT, content = "Je propose.") {
  const sent = await w.user.execute({ content: "Il manque quelqu'un ?" });
  if (!sent.ok) throw new Error(sent.error.message);
  const reply = await w.record.execute({
    conversationId: sent.value.conversation.id,
    requestId: "req-1",
    content,
    proposal,
  });
  if (!reply.ok) throw new Error(reply.error.message);
  return reply.value;
}
const agentsOf = (w: World) => w.world.uow.snapshot().agents;
const hiredEntries = (w: World) =>
  w.world.uow.snapshot().activity.filter((entry) => entry.type === "agent.hired");
const reread = async (w: World, id: string) =>
  (await w.world.uow.run((tx) => tx.conversationMessages.get(id)))?.proposal;

describe("RecordCeoReply : proposition de recrutement", () => {
  it("enregistre la proposition en attente, sous la clé `recruitment`, sans recruter", async () => {
    const w = await setup();
    const { message, proposalDropped } = await propose(w);
    expect(proposalDropped).toBe(false);
    expect(message.proposal).toEqual({
      recruitment: {
        profileId: "reviewer",
        jobTitle: "Relectrice de code",
        officeId: "office-1",
        reason: "Personne ne relit le code.",
      },
      decision: { status: "pending" },
    });
    expect(agentsOf(w)).toHaveLength(1);
  });

  it("bureau devenu plein pendant la réponse : proposition retirée, texte gardé (`proposalDropped`)", async () => {
    const w = await setup();
    await w.world.put({ agents: [agentFixture({ id: "bob" })] });
    const { message, proposalDropped } = await propose(w);
    expect(proposalDropped).toBe(true);
    expect(message).toMatchObject({ proposal: null, content: "Je propose." });
  });

  it("sans texte, enregistre le texte fixe des recrutements", async () => {
    const w = await setup();
    const unknown = { ...RECRUITMENT, profileId: "inconnu" };
    const { message, proposalDropped } = await propose(w, unknown, "");
    expect(message.content).toBe(LAPSED_RECRUITMENT_PROPOSAL_TEXT);
    expect(proposalDropped).toBe(false);
  });
});

describe("AcceptMessageProposal : proposition de recrutement", () => {
  it("recrute le profil dans le bureau, journalise `agent.hired` et garde l'agent dans la décision", async () => {
    const w = await setup();
    const { message } = await propose(w);
    const result = await w.accept.execute({ messageId: message.id });
    if (!result.ok || !("agent" in result.value)) throw new Error("recrutement attendu");
    const { agent } = result.value;
    expect(agent).toMatchObject({
      profileId: "reviewer",
      name: "Rose",
      officeId: "office-1",
      model: "sonnet",
    });
    expect(result.value.message.proposal?.decision).toEqual({
      status: "accepted",
      agentId: agent?.id,
      agentName: "Rose",
      at: 1_000,
    });
    expect(agentsOf(w)).toHaveLength(2);
    expect(hiredEntries(w)).toHaveLength(1);
  });

  it("nom déjà pris : le serveur le rend unique, et la décision relue garde ce nom", async () => {
    const w = await setup();
    await w.world.uow.run((tx) => tx.agents.save(agentFixture({ name: "Rose" })));
    const { message } = await propose(w);
    await w.accept.execute({ messageId: message.id });
    expect((await reread(w, message.id))?.decision).toMatchObject({ agentName: "Rose (2)" });
  });

  it("acceptations simultanées : un seul agent, la même réponse", async () => {
    const w = await setup();
    const { message } = await propose(w);
    const results = await Promise.all(
      [1, 2, 3].map(() => w.accept.execute({ messageId: message.id })),
    );
    const ids = results.map((r) => (r.ok && "agent" in r.value ? r.value.agent?.id : "échec"));
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).not.toBe("échec");
    expect(agentsOf(w)).toHaveLength(2);
    expect(hiredEntries(w)).toHaveLength(1);
  });

  it("agent congédié après l'acceptation : accepter de nouveau ne recrute pas une seconde fois", async () => {
    const w = await setup();
    const { message } = await propose(w);
    const first = await w.accept.execute({ messageId: message.id });
    if (!first.ok || !("agent" in first.value)) throw new Error("recrutement attendu");
    const { agent } = first.value;
    await w.world.uow.run((tx) => tx.agents.delete(agent!.id));
    const again = await w.accept.execute({ messageId: message.id });
    expect(again).toMatchObject({ ok: true, value: { agent: null } });
    expect(agentsOf(w)).toHaveLength(1);
  });

  const changes: { code: string; change: (w: World) => Promise<unknown> }[] = [
    {
      code: "office_full",
      change: (w) => w.world.put({ agents: [agentFixture({ id: "bob" })] }),
    },
    {
      code: "profile_already_hired",
      change: (w) =>
        w.world.uow.run((tx) => tx.agents.save(agentFixture({ profileId: "reviewer" }))),
    },
    {
      code: "unknown_reference",
      change: (w) =>
        w.world.uow.run(async (tx) => {
          await tx.agents.delete("agent-1");
          await tx.offices.delete("office-1");
        }),
    },
  ];
  it.each(changes)(
    "situation changée entre-temps ($code) : refus, rien n'est écrit, la carte reste en attente",
    async ({ code, change }) => {
      const w = await setup();
      const { message } = await propose(w);
      await change(w);
      const before = agentsOf(w).length;
      const result = await w.accept.execute({ messageId: message.id });
      expect(!result.ok && result.error.code).toBe(code);
      expect(agentsOf(w)).toHaveLength(before);
      expect(hiredEntries(w)).toHaveLength(0);
      expect((await reread(w, message.id))?.decision).toEqual({ status: "pending" });
    },
  );

  it("un recrutement ne se corrige pas : refusé, rien n'est écrit", async () => {
    const w = await setup();
    const { message } = await propose(w);
    const result = await w.accept.execute({
      messageId: message.id,
      overrides: { officeId: "office-2" },
    });
    expect(!result.ok && result.error.code).toBe("invalid");
    expect(agentsOf(w)).toHaveLength(1);
  });
});

describe("DeclineTaskProposal : proposition de recrutement", () => {
  it("refuser ne recrute personne, se relit, et empêche d'accepter ensuite", async () => {
    const w = await setup();
    const { message } = await propose(w);
    expect((await w.decline.execute({ messageId: message.id })).ok).toBe(true);
    expect(await reread(w, message.id)).toMatchObject({
      recruitment: { profileId: "reviewer" },
      decision: { status: "declined", at: 1_000 },
    });
    const after = await w.accept.execute({ messageId: message.id });
    expect(!after.ok && after.error.code).toBe("proposal_decided");
    expect(agentsOf(w)).toHaveLength(1);
  });

  it("une proposition acceptée ne se refuse plus", async () => {
    const w = await setup();
    const { message } = await propose(w);
    await w.accept.execute({ messageId: message.id });
    const declined = await w.decline.execute({ messageId: message.id });
    expect(!declined.ok && declined.error.code).toBe("proposal_decided");
  });
});
