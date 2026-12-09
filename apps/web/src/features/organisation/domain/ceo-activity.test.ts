import { describe, expect, it } from "vitest";
import { countDistributedToday } from "./ceo-activity";

const decided = (at: number, source: "ceo" | "user" = "ceo") => ({
  ceoDecision: { agentId: "a", reason: "r", reformulatedPrompt: null, source, decidedAt: at },
});

describe("countDistributedToday : tâches réparties aujourd'hui par le CEO (#89)", () => {
  const now = new Date(2026, 11, 9, 14, 30).getTime();

  it("compte les décisions du jour, du premier au dernier instant", () => {
    const tasks = [
      decided(new Date(2026, 11, 9, 0, 0, 0).getTime()),
      decided(new Date(2026, 11, 9, 9, 15).getTime()),
      decided(new Date(2026, 11, 9, 23, 59, 59).getTime()),
    ];
    expect(countDistributedToday(tasks, now)).toBe(3);
  });

  it("ignore les décisions d'hier et de demain, et les tâches sans décision", () => {
    const tasks = [
      decided(new Date(2026, 11, 8, 23, 59, 59).getTime()),
      decided(new Date(2026, 11, 10, 0, 0, 0).getTime()),
      { ceoDecision: null },
    ];
    expect(countDistributedToday(tasks, now)).toBe(0);
  });

  it("compte aussi la tâche dont l'utilisateur a choisi un autre agent (elle passe par le CEO)", () => {
    expect(countDistributedToday([decided(now, "user"), decided(now, "ceo")], now)).toBe(2);
  });

  it("zéro sans tâche", () => {
    expect(countDistributedToday([], now)).toBe(0);
  });
});
