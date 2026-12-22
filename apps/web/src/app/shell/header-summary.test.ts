import { describe, expect, it } from "vitest";
import { countAgents } from "./header-summary";

describe("countAgents", () => {
  it("additionne les agents de tous les bureaux", () => {
    expect(countAgents({ a: [1, 2], b: [3], c: undefined })).toBe(3);
  });

  it("vaut 0 sans bureau", () => {
    expect(countAgents({})).toBe(0);
  });
});
