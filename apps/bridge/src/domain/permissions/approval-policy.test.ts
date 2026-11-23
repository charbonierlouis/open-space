import { describe, expect, it } from "vitest";
import { autoApprovedTools } from "./approval-policy";

describe("autoApprovedTools", () => {
  it("ne garde que allowedTools avec ask_always", () => {
    expect(autoApprovedTools(["Bash"], "ask_always")).toEqual(["Bash"]);
  });

  it("ajoute la lecture seule avec auto_read_only, sans doublon", () => {
    const tools = autoApprovedTools(["Read", "Bash"], "auto_read_only");
    expect(tools).toEqual(expect.arrayContaining(["Read", "Glob", "Grep", "LS", "Bash"]));
    expect(tools.filter((t) => t === "Read")).toHaveLength(1);
  });
});
