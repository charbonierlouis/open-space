import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_LIMIT,
  MAX_AGENT_LIMIT,
  MIN_AGENT_LIMIT,
  agentLimit,
  dispatchCapacity,
} from "./agent-limit";

describe("agentLimit : nombre maximal d'agents au travail en même temps (#409)", () => {
  it("va de 1 à 10, 3 par défaut", () => {
    expect([MIN_AGENT_LIMIT, DEFAULT_AGENT_LIMIT, MAX_AGENT_LIMIT]).toEqual([1, 3, 10]);
  });

  it.each([1, 3, 10])("accepte %d", (value) => {
    expect(agentLimit(value)).toEqual({ ok: true, value });
  });

  it.each([0, 11, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY])("refuse %d", (value) => {
    expect(agentLimit(value)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "maxConcurrentAgents" },
    });
  });
});

describe("dispatchCapacity : la plus petite de la limite et de la capacité annoncée (#409)", () => {
  it("la limite de l'entreprise l'emporte sur un ordinateur plus puissant", () => {
    expect(dispatchCapacity(2, 10)).toBe(2);
  });

  it("la capacité de l'ordinateur l'emporte sur une limite plus haute", () => {
    expect(dispatchCapacity(8, 3)).toBe(3);
  });
});
