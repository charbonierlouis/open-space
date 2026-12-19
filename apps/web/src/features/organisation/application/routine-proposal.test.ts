import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { LAPSED_ROUTINE_PROPOSAL_TEXT } from "../domain/conversation";
import type { TaskProposalDraft } from "../domain/task-proposal";
import { AcceptMessageProposal } from "./accept-message-proposal";
import { DeclineTaskProposal } from "./decline-task-proposal";
import { RecordCeoReply, type RoutineProposalDraftInput } from "./record-ceo-reply";
import { RecordUserMessage } from "./record-user-message";

const ROUTINE: RoutineProposalDraftInput = {
  kind: "routine",
  title: "Rapport du matin",
  description: "Résumer les ventes.",
  officeId: "office-1",
  agentId: "agent-1",
  schedule: { kind: "daily", time: { hour: 8, minute: 30 } },
  timeZone: "Europe/Paris",
  reason: "Ada suit les ventes.",
};

const setup = async () => {
  const world = createOrganisationWorld();
  await world.put({ offices: [officeFixture()], agents: [agentFixture()] });
  return {
    world,
    user: new RecordUserMessage(...world.deps),
    record: new RecordCeoReply(...world.deps),
    accept: new AcceptMessageProposal(...world.deps),
    decline: new DeclineTaskProposal(world.uow, world.clock),
  };
};
type World = Awaited<ReturnType<typeof setup>>;

async function propose(
  w: World,
  proposal: RoutineProposalDraftInput | TaskProposalDraft = ROUTINE,
  content = "Je propose.",
) {
  const sent = await w.user.execute({ content: "Un rapport chaque matin ?" });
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

describe("RecordCeoReply : proposition de routine", () => {
  it("enregistre la proposition en attente, sous la clé `routine`, sans créer de routine", async () => {
    const w = await setup();
    const { message, proposalDropped } = await propose(w);
    expect(proposalDropped).toBe(false);
    expect(message.proposal).toEqual({
      routine: {
        title: "Rapport du matin",
        description: "Résumer les ventes.",
        officeId: "office-1",
        agentId: "agent-1",
        schedule: { kind: "daily", time: { hour: 8, minute: 30 } },
        timeZone: "Europe/Paris",
        reason: "Ada suit les ventes.",
      },
      decision: { status: "pending" },
    });
    expect(w.world.uow.snapshot().routines).toHaveLength(0);
  });

  it("retire une proposition devenue invalide et garde le texte (`proposalDropped`)", async () => {
    const w = await setup();
    const { message, proposalDropped } = await propose(w, { ...ROUTINE, agentId: "congedie" });
    expect(proposalDropped).toBe(true);
    expect(message.proposal).toBeNull();
    expect(message.content).toBe("Je propose.");
  });

  it("sans texte, enregistre le texte fixe des routines, sans `proposalDropped`", async () => {
    const w = await setup();
    const bad = { ...ROUTINE, timeZone: "Mars/Olympus" };
    const { message, proposalDropped } = await propose(w, bad, "");
    expect(message.content).toBe(LAPSED_ROUTINE_PROPOSAL_TEXT);
    expect(LAPSED_ROUTINE_PROPOSAL_TEXT).toBe("Ma proposition de routine n'est plus valable.");
    expect(proposalDropped).toBe(false);
  });
});

describe("AcceptMessageProposal : proposition de routine", () => {
  it("crée la routine (prochaine échéance, sans fin, rattrapage `run_once`) et garde son identifiant", async () => {
    const w = await setup();
    const { message } = await propose(w);
    const result = await w.accept.execute({ messageId: message.id });
    expect(result.ok && "routine" in result.value).toBe(true);
    if (!result.ok || !("routine" in result.value)) return;
    const [routine] = w.world.uow.snapshot().routines;
    expect(routine).toMatchObject({
      title: "Rapport du matin",
      description: "Résumer les ventes.",
      officeId: "office-1",
      assignee: { kind: "agent", agentId: "agent-1" },
      schedule: { kind: "daily", time: { hour: 8, minute: 30 } },
      timeZone: "Europe/Paris",
      endsAt: null,
      missedPolicy: "run_once",
      status: "active",
    });
    // 1970-01-01 01:00 à Paris (horloge de test à 1 s) : la prochaine échéance est le jour même, 08:30 locales.
    expect(routine?.nextDueAt).toBe(Date.UTC(1970, 0, 1, 7, 30));
    expect(result.value.routine?.routine.id).toBe(routine?.id);
    expect(result.value.message.proposal?.decision).toEqual({
      status: "accepted",
      routineId: routine?.id,
      at: 1_000,
    });
  });

  it("deux ou trois acceptations simultanées ne créent qu'une routine", async () => {
    const w = await setup();
    const { message } = await propose(w);
    const results = await Promise.all(
      [1, 2, 3].map(() => w.accept.execute({ messageId: message.id })),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect(w.world.uow.snapshot().routines).toHaveLength(1);
    const ids = results.map((r) => r.ok && "routine" in r.value && r.value.routine?.routine.id);
    expect(new Set(ids).size).toBe(1);
  });

  it("refuser n'écrit rien dans `routines`, et on ne peut plus accepter", async () => {
    const w = await setup();
    const { message } = await propose(w);
    const declined = await w.decline.execute({ messageId: message.id });
    expect(declined.ok && declined.value.proposal).toMatchObject({
      routine: { title: "Rapport du matin" },
      decision: { status: "declined", at: 1_000 },
    });
    expect(w.world.uow.snapshot().routines).toHaveLength(0);
    const after = await w.accept.execute({ messageId: message.id });
    expect(!after.ok && after.error).toMatchObject({ code: "proposal_decided" });
    expect(w.world.uow.snapshot().routines).toHaveLength(0);
  });

  it("une routine ne se corrige pas : refusé, rien n'est écrit, la proposition reste en attente", async () => {
    const w = await setup();
    const { message } = await propose(w);
    const result = await w.accept.execute({ messageId: message.id, overrides: { title: "Autre" } });
    expect(!result.ok && result.error.code).toBe("invalid");
    expect(w.world.uow.snapshot().routines).toHaveLength(0);
    expect((await w.accept.execute({ messageId: message.id })).ok).toBe(true);
  });

  it("un agent congédié depuis la proposition : rien n'est écrit, la proposition reste en attente", async () => {
    const w = await setup();
    const { message } = await propose(w);
    await w.world.uow.run(async (tx) => tx.agents.delete("agent-1"));
    const result = await w.accept.execute({ messageId: message.id });
    expect(result.ok).toBe(false);
    expect(w.world.uow.snapshot().routines).toHaveLength(0);
    const reread = await w.world.uow.run((tx) => tx.conversationMessages.get(message.id));
    expect(reread?.proposal?.decision).toEqual({ status: "pending" });
  });

  it("la décision se relit après rechargement", async () => {
    const w = await setup();
    const { message } = await propose(w);
    await w.accept.execute({ messageId: message.id });
    const reread = await w.world.uow.run((tx) => tx.conversationMessages.get(message.id));
    expect(reread?.proposal).toMatchObject({
      routine: { title: "Rapport du matin" },
      decision: { status: "accepted", routineId: w.world.uow.snapshot().routines[0]?.id },
    });
  });
});

describe("non-régression : proposition de tâche déjà en base", () => {
  it("une ligne `{ task, decision }` se relit et s'accepte comme avant", async () => {
    const w = await setup();
    const { message } = await propose(w, {
      title: "Page FAQ",
      description: "Rédiger la FAQ.",
      officeId: "office-1",
      agentId: "agent-1",
      reason: "Ada connaît le site.",
    });
    expect(message.proposal).toEqual({
      task: {
        title: "Page FAQ",
        description: "Rédiger la FAQ.",
        officeId: "office-1",
        agentId: "agent-1",
        reason: "Ada connaît le site.",
      },
      decision: { status: "pending" },
    });
    const result = await w.accept.execute({ messageId: message.id });
    expect(result.ok && "task" in result.value && result.value.task?.title).toBe("Page FAQ");
    expect(w.world.uow.snapshot().routines).toHaveLength(0);
    expect(w.world.uow.snapshot().tasks).toHaveLength(1);
  });
});
