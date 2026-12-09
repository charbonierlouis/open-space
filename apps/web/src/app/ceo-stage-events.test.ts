import { describe, expect, it } from "vitest";
import {
  IDLE_CEO_STAGE,
  reduceCeoStage,
  type CeoStage,
} from "@/features/office-scene/domain/ceo-stage";
import {
  ceoStageEvents,
  initialCeoStage,
  isThinking,
  type CeoRequestsSnapshot,
} from "./ceo-stage-events";

const thinking: CeoRequestsSnapshot = { t1: { phase: "thinking" } };
const proposal: CeoRequestsSnapshot = {
  t1: { phase: "proposal", decision: { agentId: "camille" } },
};

describe("ceoStageEvents : décisions du CEO (#88) → animation de la scène (#89)", () => {
  it("rien ne bouge : aucun événement", () => {
    expect(ceoStageEvents({}, {})).toEqual([]);
    expect(ceoStageEvents(thinking, thinking)).toEqual([]);
  });

  it("une décision se met à réfléchir (aussi après avoir attendu son tour)", () => {
    expect(ceoStageEvents({}, thinking)).toEqual([{ type: "thinking-started" }]);
    expect(ceoStageEvents({ t1: { phase: "queued" } }, thinking)).toEqual([
      { type: "thinking-started" },
    ]);
  });

  it("la proposition arrive : le CEO confie à l'agent proposé", () => {
    expect(ceoStageEvents(thinking, proposal)).toEqual([{ type: "decided", agentId: "camille" }]);
  });

  it("confié directement (réglage automatique) : le CEO confie à l'agent de la tâche", () => {
    expect(ceoStageEvents(thinking, { t1: { phase: "assigned", agentId: "boris" } })).toEqual([
      { type: "decided", agentId: "boris" },
    ]);
  });

  it("échec, suggestion d'embauche ou annulation : la réflexion s'arrête, sans geste", () => {
    const stopped = [{ type: "thinking-stopped" }];
    expect(ceoStageEvents(thinking, { t1: { phase: "failed" } })).toEqual(stopped);
    expect(ceoStageEvents(thinking, { t1: { phase: "hire" } })).toEqual(stopped);
    expect(ceoStageEvents(thinking, {})).toEqual(stopped);
  });

  it("valider la proposition ne rejoue pas le geste (déjà joué à la proposition)", () => {
    expect(
      ceoStageEvents(proposal, { t1: { phase: "assigning", decision: { agentId: "camille" } } }),
    ).toEqual([]);
    expect(ceoStageEvents(proposal, { t1: { phase: "assigned", agentId: "camille" } })).toEqual([]);
  });

  it("une proposition déjà là au chargement ne déclenche rien", () => {
    expect(ceoStageEvents({}, proposal)).toEqual([]);
  });

  it("deux tâches : la première décidée pendant que la seconde réfléchit", () => {
    const prev: CeoRequestsSnapshot = { t1: { phase: "thinking" }, t2: { phase: "queued" } };
    const next: CeoRequestsSnapshot = {
      t1: { phase: "proposal", decision: { agentId: "camille" } },
      t2: { phase: "thinking" },
    };
    expect(ceoStageEvents(prev, next)).toEqual([
      { type: "decided", agentId: "camille" },
      { type: "thinking-started" },
    ]);
  });
});

describe("la file d'attente n'écrase pas le geste (#89)", () => {
  const play = (events: ReturnType<typeof ceoStageEvents>, from: CeoStage = IDLE_CEO_STAGE) =>
    events.reduce(reduceCeoStage, from);

  it("décision puis réflexion suivante dans le même rendu : le geste est joué avant la réflexion", () => {
    const prev: CeoRequestsSnapshot = { t1: { phase: "thinking" }, t2: { phase: "queued" } };
    const next: CeoRequestsSnapshot = {
      t1: { phase: "proposal", decision: { agentId: "camille" } },
      t2: { phase: "thinking" },
    };
    const stage = play(ceoStageEvents(prev, next), { mode: "thinking" });
    expect(stage).toEqual({ mode: "delegating", agentId: "camille", thinkingPending: true });
    expect(reduceCeoStage(stage, { type: "gesture-ended" })).toEqual({ mode: "thinking" });
  });

  it("réflexion suivante qui démarre pendant le geste : elle attend la fin du geste", () => {
    const gesture: CeoStage = { mode: "delegating", agentId: "camille", thinkingPending: false };
    const stage = play(
      ceoStageEvents({ t2: { phase: "queued" } }, { t2: { phase: "thinking" } }),
      gesture,
    );
    expect(stage).toMatchObject({ mode: "delegating", thinkingPending: true });
  });
});

describe("état initial au montage (#89)", () => {
  it("isThinking : une réflexion en cours", () => {
    expect(isThinking(thinking)).toBe(true);
    expect(isThinking(proposal)).toBe(false);
    expect(isThinking({})).toBe(false);
  });

  it("monte directement en réflexion si le CEO réfléchit déjà, au repos sinon", () => {
    expect(initialCeoStage(thinking)).toEqual({ mode: "thinking" });
    expect(initialCeoStage(proposal)).toEqual(IDLE_CEO_STAGE);
    expect(initialCeoStage({})).toEqual(IDLE_CEO_STAGE);
  });
});
