import { describe, expect, it } from "vitest";
import { AGENT_NAME_HINT } from "./agent-prompt-hint";

describe("aide des consignes d'un agent (#271)", () => {
  it("explique que {{nom}} sera remplacé par le nom de l'agent", () => {
    expect(AGENT_NAME_HINT).toBe("Écrivez {{nom}} : il sera remplacé par le nom de l'agent.");
  });
});
