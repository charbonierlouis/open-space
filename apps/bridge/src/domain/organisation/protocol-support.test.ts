import { describe, expect, it } from "vitest";
import { supportsAgentActions } from "./protocol-support";

describe("supportsAgentActions", () => {
  it("n'existe qu'à partir de la version 23", () => {
    expect(supportsAgentActions(22)).toBe(false);
    expect(supportsAgentActions(23)).toBe(true);
    expect(supportsAgentActions(24)).toBe(true);
  });
});
