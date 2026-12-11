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
const STDIO = {
  kind: "connector",
  id: "github",
  name: "GitHub",
  transport: "stdio",
  command: "npx -y @acme/mcp@1.0.0",
};
const HTTP = {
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
      assign({
        tools: [{ ...STDIO, env: { TOKEN: "secret" }, headers: { A: "b" } }, HTTP, PLUGIN, BROWSER],
      }),
    );
    expect(result.ok && result.command.kind === "assign" && result.command.command.tools).toEqual([
      STDIO,
      HTTP,
      PLUGIN,
      BROWSER,
    ]);
  });

  it("valeur sémantiquement douteuse mais de forme correcte : transmise (le cas d'usage dira invalid)", () => {
    const result = parseAppCommand(assign({ tools: [{ ...STDIO, command: "a;b" }] }));
    expect(result.ok).toBe(true);
  });

  it.each([
    ["pas un tableau", "oui"],
    ["élément non objet", [1]],
    ["kind inconnu", [{ ...PLUGIN, kind: "autre" }]],
    ["id manquant", [{ ...PLUGIN, id: undefined }]],
    ["name non chaîne", [{ ...PLUGIN, name: 3 }]],
    ["transport inconnu", [{ ...STDIO, transport: "ws" }]],
    ["command manquante", [{ ...STDIO, command: undefined }]],
    ["url manquante", [{ ...HTTP, url: 1 }]],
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
  it("traduit la demande de liaison", () => {
    expect(parseAppCommand(JSON.stringify({ type: "tool.link", tool: HTTP }))).toEqual({
      ok: true,
      command: { kind: "linkTool", tool: HTTP },
    });
  });

  it.each(["auto", "access_key"] as const)("transmet la méthode de liaison %s (#191)", (method) => {
    expect(parseAppCommand(JSON.stringify({ type: "tool.link", tool: HTTP, method }))).toEqual({
      ok: true,
      command: { kind: "linkTool", tool: HTTP, method },
    });
  });

  it("sans méthode, la commande n'en porte pas (équivaut à auto)", () => {
    const result = parseAppCommand(JSON.stringify({ type: "tool.link", tool: HTTP }));
    expect(result).toEqual({ ok: true, command: { kind: "linkTool", tool: HTTP } });
    expect(result.ok && "method" in result.command).toBe(false);
  });

  it.each(["oauth", "", 1, null, {}, ["auto"]])("refuse une méthode invalide : %j", (method) => {
    const result = parseAppCommand(JSON.stringify({ type: "tool.link", tool: HTTP, method }));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/method/);
  });

  it.each([undefined, "x", { ...HTTP, url: undefined }, { kind: "autre" }])(
    "refuse un outil mal formé : %j",
    (tool) => {
      const result = parseAppCommand(JSON.stringify({ type: "tool.link", tool }));
      expect(result.ok).toBe(false);
    },
  );
});

describe("tools.check", () => {
  it("traduit la demande d'état", () => {
    expect(parseAppCommand(JSON.stringify({ type: "tools.check", tools: [STDIO, HTTP] }))).toEqual({
      ok: true,
      command: { kind: "checkTools", tools: [STDIO, HTTP] },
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
