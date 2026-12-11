import { MAX_AGENT_TOOL_NAME_LENGTH, MAX_REQUESTABLE_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseAppCommand, parseSessionSpec } from "./command-parser";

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

const specOf = (agent: Record<string, unknown>) => {
  const parsed = parseAppCommand(assign(agent));
  if (!parsed.ok || parsed.command.kind !== "assign") throw new Error("attendu : assign");
  return parsed.command.command.spec;
};

describe("task.assign : requestableTools (#69)", () => {
  it("absent : la spécification n'en porte pas", () => {
    expect(specOf(AGENT)).not.toHaveProperty("requestableTools");
  });

  it("liste vide : transmise telle quelle (rien ne peut être demandé)", () => {
    expect(specOf({ ...AGENT, requestableTools: [] }).requestableTools).toEqual([]);
  });

  it("liste valide : transmise à la spécification", () => {
    expect(specOf({ ...AGENT, requestableTools: ["Write", "Bash"] }).requestableTools).toEqual([
      "Write",
      "Bash",
    ]);
  });

  it("accepte exactement les bornes", () => {
    const names = Array.from({ length: MAX_REQUESTABLE_TOOLS }, (_, i) => `T${i}`);
    expect(specOf({ ...AGENT, requestableTools: names }).requestableTools).toHaveLength(
      MAX_REQUESTABLE_TOOLS,
    );
    const long = "a".repeat(MAX_AGENT_TOOL_NAME_LENGTH);
    expect(specOf({ ...AGENT, requestableTools: [long] }).requestableTools).toEqual([long]);
  });

  it.each([
    ["pas un tableau", "Bash"],
    ["objet", { Bash: true }],
    ["null", null],
    ["élément non texte", ["Bash", 3]],
    ["règle plutôt qu'un nom", ["Bash(*)"]],
    ["virgule", ["Bash,Write"]],
    ["option de CLI", ["--dangerous"]],
    ["nom vide", [""]],
    ["doublon", ["Bash", "Bash"]],
    ["nom trop long", ["a".repeat(MAX_AGENT_TOOL_NAME_LENGTH + 1)]],
    ["trop de noms", Array.from({ length: MAX_REQUESTABLE_TOOLS + 1 }, (_, i) => `T${i}`)],
  ])("liste invalide (%s) : error avec taskId, aucune session", (_label, requestableTools) => {
    expect(parseAppCommand(assign({ ...AGENT, requestableTools }))).toEqual({
      ok: false,
      error: expect.stringContaining("requestableTools"),
      taskId: "t1",
    });
  });
});

describe("parseSessionSpec : fermé par construction (#69)", () => {
  it.each([["Bash"], [null], [["Bash", 3]], [["Bash", "Bash"]]])(
    "liste requestableTools invalide (%j) : aucune spécification, jamais une spécification sans restriction",
    (requestableTools) => {
      expect(parseSessionSpec({ ...AGENT, requestableTools }, "projet")).toBeNull();
    },
  );

  it("liste valide ou absente : spécification construite", () => {
    expect(parseSessionSpec({ ...AGENT, requestableTools: ["Bash"] }, "projet")).toMatchObject({
      requestableTools: ["Bash"],
    });
    expect(parseSessionSpec(AGENT, "projet")).not.toBeNull();
  });
});
