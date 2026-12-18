import { describe, expect, it } from "vitest";
import { TaskCreationBudget } from "./task-creation-budget";

describe("TaskCreationBudget", () => {
  it("décompte chaque demande émise jusqu'à épuisement", () => {
    const budget = new TaskCreationBudget(2);
    expect(budget.remaining).toBe(2);
    expect(budget.spend()).toBe(true);
    expect(budget.spend()).toBe(true);
    expect(budget.remaining).toBe(0);
    expect(budget.spend()).toBe(false);
    expect(budget.remaining).toBe(0);
  });

  it("un budget nul ou négatif est épuisé d'emblée", () => {
    expect(new TaskCreationBudget(0).spend()).toBe(false);
    expect(new TaskCreationBudget(-3).remaining).toBe(0);
  });

  it("rend une unité décomptée, sans dépasser le budget initial", () => {
    const budget = new TaskCreationBudget(1);
    budget.spend();
    budget.refund();
    expect(budget.remaining).toBe(1);
    budget.refund();
    expect(budget.remaining).toBe(1);
  });
});
