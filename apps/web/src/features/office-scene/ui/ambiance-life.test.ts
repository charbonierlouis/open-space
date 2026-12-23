import { describe, expect, it, vi } from "vitest";
import { ambientPoseOf } from "../domain/ambiance-state";
import { computeFloorPlan, type OfficeRoomInput } from "../domain/floor-plan";
import { AmbianceLife } from "./ambiance-life";

const office = (overrides: Partial<OfficeRoomInput> = {}): OfficeRoomInput => ({
  id: "a",
  name: "A",
  seats: 4,
  slot: { x: 0, y: 0 },
  ambiance: "light_wood",
  occupants: [
    { id: "ada", color: "#e11d48" },
    { id: "bob", color: "#e11d48" },
  ],
  ...overrides,
});

/** Horloge et minuteur à la main : `advance` déclenche les réveils programmés. */
function setup(random: () => number = () => 0) {
  let now = 0;
  let timer: { at: number; run: () => void } | null = null;
  const wakes = vi.fn();
  const life = new AmbianceLife({
    now: () => now,
    random,
    schedule: (delayMs, run) => {
      const mine = { at: now + delayMs, run };
      timer = mine;
      return () => {
        if (timer === mine) timer = null;
      };
    },
  });
  life.subscribe(wakes);
  return {
    life,
    wakes,
    pending: () => timer !== null,
    advance(ms: number) {
      const until = now + ms;
      while (timer !== null && timer.at <= until) {
        const due: { at: number; run: () => void } = timer;
        timer = null;
        now = due.at;
        due.run();
      }
      now = until;
    },
    now: () => now,
  };
}

const plan = computeFloorPlan([office()]);
const idle = {};

describe("AmbianceLife : relie le planificateur à la scène (#346)", () => {
  it("réglage désactivé : aucun minuteur, aucun réveil, personne ne bouge", () => {
    const { life, wakes, pending, advance } = setup();
    life.configure({ plan, activities: idle, active: false });
    wakes.mockClear();
    advance(3_600_000);
    expect(pending()).toBe(false);
    expect(wakes).not.toHaveBeenCalled();
    expect(life.state.trips.size).toBe(0);
  });

  it("activé : un agent libre part, la scène est réveillée, et entre deux événements rien ne tourne", () => {
    const { life, wakes, pending, advance } = setup();
    life.configure({ plan, activities: idle, active: true });
    expect(pending()).toBe(true);
    wakes.mockClear();
    advance(19_000);
    expect(wakes).not.toHaveBeenCalled();
    advance(2000);
    expect(life.state.trips.size).toBeGreaterThan(0);
    expect(wakes).toHaveBeenCalled();
  });

  it("une tâche arrive : l'agent est rappelé tout de suite", () => {
    const { life, advance } = setup();
    life.configure({ plan, activities: idle, active: true });
    advance(24_000);
    const [id] = [...life.state.trips.keys()];
    life.configure({ plan, activities: { [id!]: { activity: "thinking" } }, active: true });
    expect(life.state.trips.get(id!)!.recalled).toBe(true);
  });

  it.each([
    ["une tâche en cours", (id: string) => ({ flags: { [id]: { working: true } as const } })],
    ["l'ordinateur déconnecté", () => ({ offline: true })],
  ])("%s, sans activité en direct : l'agent en pause est rappelé", (_case, statusFor) => {
    const { life, advance } = setup();
    life.configure({ plan, activities: idle, active: true });
    advance(24_000);
    const [id] = [...life.state.trips.keys()];
    life.configure({ plan, activities: idle, status: statusFor(id!), active: true });
    expect(life.state.trips.get(id!)!.recalled).toBe(true);
  });

  it("ordinateur déconnecté : personne ne part", () => {
    const { life, pending } = setup();
    life.configure({ plan, activities: idle, status: { offline: true }, active: true });
    expect(pending()).toBe(false);
    expect(life.state.trips.size).toBe(0);
  });

  it("désactivé (ou onglet masqué) en pleine pause : tout le monde est rassis, le minuteur s'arrête", () => {
    const { life, wakes, advance, pending } = setup();
    life.configure({ plan, activities: idle, active: true });
    advance(24_000);
    expect(life.state.trips.size).toBeGreaterThan(0);
    wakes.mockClear();
    life.configure({ plan, activities: idle, active: false });
    expect(life.state.trips.size).toBe(0);
    expect(wakes).toHaveBeenCalled();
    expect(pending()).toBe(false);
  });

  it("plan modifié (salle de pause ajoutée ou supprimée) : personne ne reste coincé", () => {
    const { life, advance, now } = setup();
    const withLounge = computeFloorPlan([office()], [], { slot: { x: 1, y: 0 } });
    life.configure({ plan: withLounge, activities: idle, active: true });
    advance(24_000);
    expect(life.state.trips.size).toBeGreaterThan(0);
    life.configure({ plan, activities: idle, active: true });
    expect(life.state.trips.size).toBe(0);
    expect(ambientPoseOf(life.state, "ada", now())).toBeNull();
  });

  it("un plan équivalent (nom changé) ne rappelle personne", () => {
    const { life, advance } = setup();
    life.configure({ plan, activities: idle, active: true });
    advance(24_000);
    const before = life.state.trips.size;
    life.configure({
      plan: computeFloorPlan([office({ name: "Autre" })]),
      activities: idle,
      active: true,
    });
    expect(life.state.trips.size).toBe(before);
  });

  it("discussion : une bulle entre les deux agents, retirée dès que l'un est rappelé", () => {
    const { life, advance } = setup();
    life.configure({ plan, activities: idle, active: true });
    expect(life.chats).toEqual([]);
    advance(40_000);
    expect(life.chats).toHaveLength(1);
    expect(life.chats[0]!.agents.map((agent) => agent.agentId)).toEqual(["ada", "bob"]);
    const chats = life.chats;
    advance(100);
    expect(life.chats).toBe(chats);
    life.configure({ plan, activities: { ada: { activity: "editing" } }, active: true });
    expect(life.chats).toEqual([]);
  });

  it("dispose : plus aucun minuteur", () => {
    const { life, pending } = setup();
    life.configure({ plan, activities: idle, active: true });
    life.dispose();
    expect(pending()).toBe(false);
  });
});
