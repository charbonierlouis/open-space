import { MAX_CONNECTOR_LEVELS, MAX_TOOL_ID_LENGTH } from "@open-space/shared/domain";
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

const parse = (connectorLevels: unknown) =>
  parseAppCommand(assign({ ...AGENT, connectorLevels }));

const specOf = (connectorLevels: unknown) => {
  const parsed = parse(connectorLevels);
  if (!parsed.ok || parsed.command.kind !== "assign") throw new Error("attendu : assign");
  return parsed.command.command.spec;
};

describe("task.assign : connectorLevels (#207)", () => {
  it("absent : la spécification n'en porte pas", () => {
    const parsed = parseAppCommand(assign(AGENT));
    if (!parsed.ok || parsed.command.kind !== "assign") throw new Error("attendu : assign");
    expect(parsed.command.command.spec).not.toHaveProperty("connectorLevels");
  });

  it("valide : propagé dans la spécification", () => {
    expect(specOf({ atlassian: "auto", slack: "never", "my-srv": "ask" }).connectorLevels).toEqual({
      atlassian: "auto",
      slack: "never",
      "my-srv": "ask",
    });
    expect(specOf({}).connectorLevels).toEqual({});
  });

  it("borne : MAX_CONNECTOR_LEVELS entrées acceptées, une de plus refusée", () => {
    const make = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`c${i}`, "auto"]));
    expect(Object.keys(specOf(make(MAX_CONNECTOR_LEVELS)).connectorLevels!)).toHaveLength(
      MAX_CONNECTOR_LEVELS,
    );
    expect(parse(make(MAX_CONNECTOR_LEVELS + 1))).toMatchObject({ ok: false, taskId: "t1" });
  });

  it.each([
    ["un tableau", ["auto"]],
    ["null", null],
    ["une chaîne", "auto"],
    ["un niveau inconnu", { slack: "always" }],
    ["un niveau non chaîne", { slack: 1 }],
    ["une clé invalide", { "Bad Key!": "auto" }],
    ["une clé vide", { "": "auto" }],
    ["une clé trop longue", { ["a".repeat(MAX_TOOL_ID_LENGTH + 1)]: "auto" }],
  ])("%s : error avec taskId, aucune session", (_label, value) => {
    const parsed = parse(value);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.taskId).toBe("t1");
      expect(parsed.error).toContain("connectorLevels");
    }
  });
});
