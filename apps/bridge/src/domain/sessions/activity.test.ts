import { describe, expect, it } from "vitest";
import { describeToolUse } from "./activity";

describe("describeToolUse", () => {
  it.each([
    ["Read", "reading", "Lit a.ts"],
    ["LS", "reading", "Liste a.ts"],
    ["Grep", "reading", "Cherche a.ts"],
    ["Glob", "reading", "Cherche a.ts"],
    ["Edit", "editing", "Édite a.ts"],
    ["NotebookEdit", "editing", "Édite a.ts"],
  ])("%s -> %s", (tool, activity, detail) => {
    expect(describeToolUse(tool, { file_path: "a.ts" })).toEqual({ activity, detail });
  });

  it("Bash exécute une commande", () => {
    expect(describeToolUse("Bash", { command: "ls" })).toEqual({
      activity: "running_command",
      detail: "Exécute : ls",
    });
  });

  it("un autre outil donne thinking", () => {
    expect(describeToolUse("WebFetch", { url: "https://x" })).toEqual({
      activity: "thinking",
      detail: "Utilise WebFetch https://x",
    });
  });

  it("sans cible, le détail se limite au verbe", () => {
    expect(describeToolUse("Read", {})).toEqual({ activity: "reading", detail: "Lit" });
    expect(describeToolUse("Bash", null).detail).toBe("Exécute :");
  });
});
