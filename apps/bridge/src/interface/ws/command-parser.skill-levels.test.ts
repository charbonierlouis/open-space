import { MAX_SKILL_LEVELS, MAX_SKILL_NAME_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const AGENT = {
  id: "a1",
  name: "Ada",
  systemPrompt: "",
  allowedTools: ["Read"],
  toolApproval: "ask_always",
  model: "",
};
const assign = (agent: Record<string, unknown>) =>
  JSON.stringify({
    type: "task.assign",
    taskId: "t1",
    attemptId: "at-1",
    agent,
    workingDirectory: "projet",
    prompt: "go",
  });
const parse = (skillLevels: unknown) => parseAppCommand(assign({ ...AGENT, skillLevels }));
const specOf = (skillLevels: unknown) => {
  const parsed = parse(skillLevels);
  if (!parsed.ok || parsed.command.kind !== "assign") throw new Error("attendu : assign");
  return parsed.command.command.spec;
};

describe("task.assign : skillLevels (#209)", () => {
  it("absent : la spécification n'en porte pas", () => {
    const parsed = parseAppCommand(assign(AGENT));
    if (!parsed.ok || parsed.command.kind !== "assign") throw new Error("attendu : assign");
    expect(parsed.command.command.spec).not.toHaveProperty("skillLevels");
  });

  it("valide : propagé dans la spécification", () => {
    expect(
      specOf({ "jira-ticket-analysis": "auto", deploy: "never", x1: "ask" }).skillLevels,
    ).toEqual({
      "jira-ticket-analysis": "auto",
      deploy: "never",
      x1: "ask",
    });
    expect(specOf({}).skillLevels).toEqual({});
  });

  it("borne : MAX_SKILL_LEVELS entrées acceptées, une de plus refusée", () => {
    const make = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`s${i}`, "auto"]));
    expect(Object.keys(specOf(make(MAX_SKILL_LEVELS)).skillLevels!)).toHaveLength(MAX_SKILL_LEVELS);
    expect(parse(make(MAX_SKILL_LEVELS + 1))).toMatchObject({ ok: false, taskId: "t1" });
  });

  it.each([
    ["un tableau", ["auto"]],
    ["null", null],
    ["une chaîne", "auto"],
    ["un niveau inconnu", { deploy: "always" }],
    ["un niveau non chaîne", { deploy: 1 }],
    ["une clé en majuscules", { Deploy: "auto" }],
    ["une clé avec deux-points", { "open-space-workspace:deploy": "auto" }],
    ["une clé vide", { "": "auto" }],
    ["une clé trop longue", { ["a".repeat(MAX_SKILL_NAME_LENGTH + 1)]: "auto" }],
  ])("%s : error avec taskId, aucune session", (_label, value) => {
    const parsed = parse(value);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.taskId).toBe("t1");
      expect(parsed.error).toContain("skillLevels");
    }
  });
});
