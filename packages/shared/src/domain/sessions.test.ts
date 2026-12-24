import { describe, expect, it } from "vitest";
import { DEFAULT_AGENT_LIMIT, DEFAULT_BRIDGE_CAPACITY } from "./sessions";

describe("agents au travail en même temps : deux défauts distincts (#410)", () => {
  it("le réglage de l'entreprise vaut 3, la capacité de l'ordinateur relié 10", () => {
    expect([DEFAULT_AGENT_LIMIT, DEFAULT_BRIDGE_CAPACITY]).toEqual([3, 10]);
  });
});
