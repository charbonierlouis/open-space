import { MAX_COMPANY_TOOLS } from "@open-space/shared/domain";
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
const CONNECTOR = {
  kind: "connector",
  id: "slack",
  name: "Slack",
  transport: "http",
  url: "https://a.example/mcp",
};
const PLUGIN = { kind: "plugin", id: "p", name: "P", path: "acme" };
const BROWSER = { kind: "browser", id: "browser", name: "Navigateur" };

const assign = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "task.assign",
    taskId: "t1",
    attemptId: "at-1",
    agent: AGENT,
    workingDirectory: "projet",
    prompt: "go",
    ...extra,
  });

describe("task.assign.tools", () => {
  it("absent : la commande n'a pas d'outils", () => {
    const result = parseAppCommand(assign());
    expect(result).toMatchObject({ ok: true, command: { kind: "assign" } });
    expect(
      result.ok && result.command.kind === "assign" && result.command.command,
    ).not.toHaveProperty("tools");
  });

  it("références bien formées : transmises, champs superflus retirés (jamais de secret conservé)", () => {
    const result = parseAppCommand(
      assign({ tools: [{ ...PLUGIN, env: { TOKEN: "secret" }, headers: { A: "b" } }, BROWSER] }),
    );
    expect(result.ok && result.command.kind === "assign" && result.command.command.tools).toEqual([
      PLUGIN,
      BROWSER,
    ]);
  });

  it("un connecteur n'est plus un outil à relier (#290) : liste refusée", () => {
    expect(parseAppCommand(assign({ tools: [CONNECTOR] }))).toEqual({
      ok: false,
      error: expect.stringContaining("tools"),
      taskId: "t1",
    });
  });

  it.each([
    ["pas un tableau", "oui"],
    ["élément non objet", [1]],
    ["kind inconnu", [{ ...PLUGIN, kind: "autre" }]],
    ["id manquant", [{ ...PLUGIN, id: undefined }]],
    ["name non chaîne", [{ ...PLUGIN, name: 3 }]],
    ["path manquant", [{ ...PLUGIN, path: undefined }]],
    ["identifiants en double", [PLUGIN, PLUGIN]],
    [
      "trop d'outils",
      Array.from({ length: MAX_COMPANY_TOOLS + 1 }, (_, i) => ({ ...PLUGIN, id: `p${i}` })),
    ],
  ])("liste mal formée (%s) : error avec taskId, sans session", (_label, tools) => {
    expect(parseAppCommand(assign({ tools }))).toEqual({
      ok: false,
      error: expect.stringContaining("tools"),
      taskId: "t1",
    });
  });
});

describe("tool.link", () => {
  it("traduit la demande de liaison d'un plugin", () => {
    expect(parseAppCommand(JSON.stringify({ type: "tool.link", tool: PLUGIN }))).toEqual({
      ok: true,
      command: { kind: "linkTool", tool: PLUGIN },
    });
  });

  it("ignore une méthode de liaison (#290) : la commande n'en porte pas", () => {
    const result = parseAppCommand(
      JSON.stringify({ type: "tool.link", tool: PLUGIN, method: "access_key" }),
    );
    expect(result).toEqual({ ok: true, command: { kind: "linkTool", tool: PLUGIN } });
  });

  it.each([undefined, "x", { ...PLUGIN, path: undefined }, { kind: "autre" }, CONNECTOR])(
    "refuse un outil mal formé : %j",
    (tool) => {
      const result = parseAppCommand(JSON.stringify({ type: "tool.link", tool }));
      expect(result.ok).toBe(false);
    },
  );
});

describe("tools.check", () => {
  it("traduit la demande d'état", () => {
    expect(
      parseAppCommand(JSON.stringify({ type: "tools.check", tools: [PLUGIN, BROWSER] })),
    ).toEqual({
      ok: true,
      command: { kind: "checkTools", tools: [PLUGIN, BROWSER] },
    });
  });

  it.each([
    undefined,
    "x",
    [1],
    [PLUGIN, PLUGIN],
    Array.from({ length: MAX_COMPANY_TOOLS + 1 }, (_, i) => ({ ...PLUGIN, id: `p${i}` })),
  ])("liste mal formée : error", (tools) => {
    expect(parseAppCommand(JSON.stringify({ type: "tools.check", tools })).ok).toBe(false);
  });
});
