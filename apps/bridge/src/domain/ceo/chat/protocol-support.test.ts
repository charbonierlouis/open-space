import { describe, expect, it } from "vitest";
import { supportsCeoChat } from "./protocol-support";

describe("supportsCeoChat", () => {
  it("n'existe qu'à partir de la v17", () => {
    expect(supportsCeoChat(16)).toBe(false);
    expect(supportsCeoChat(17)).toBe(true);
    expect(supportsCeoChat(18)).toBe(true);
  });
});
