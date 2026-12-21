import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const parse = (message: unknown) => parseAppCommand(JSON.stringify(message));

describe("connectors.list (#290)", () => {
  it("sans champ : lecture du cache ; refresh: true : nouvelle lecture", () => {
    expect(parse({ type: "connectors.list" })).toEqual({
      ok: true,
      command: { kind: "listConnectors", refresh: false },
    });
    expect(parse({ type: "connectors.list", refresh: true })).toEqual({
      ok: true,
      command: { kind: "listConnectors", refresh: true },
    });
  });

  it("refresh autre que true : refusé", () => {
    for (const refresh of [false, 1, "true", null, {}]) {
      expect(parse({ type: "connectors.list", refresh })).toMatchObject({ ok: false });
    }
  });
});

describe("connector.add (#290)", () => {
  const draft = { name: "github", transport: "stdio", command: "npx -y @acme/github" };

  it("brouillon transmis tel quel (champs connus seulement), validé plus loin par le cas d'usage", () => {
    expect(
      parse({
        type: "connector.add",
        requestId: "req-1",
        connector: { ...draft, env: { T: "x" } },
      }),
    ).toEqual({
      ok: true,
      command: { kind: "addConnector", requestId: "req-1", draft },
    });
    expect(
      parse({
        type: "connector.add",
        requestId: "req-2",
        connector: { name: "api", transport: "http", url: "https://a.b/mcp" },
      }),
    ).toEqual({
      ok: true,
      command: {
        kind: "addConnector",
        requestId: "req-2",
        draft: { name: "api", transport: "http", url: "https://a.b/mcp" },
      },
    });
  });

  it("requestId illisible : error, rien n'est demandé", () => {
    for (const requestId of [undefined, "", "a b", "x".repeat(500), 12]) {
      expect(parse({ type: "connector.add", requestId, connector: draft })).toMatchObject({
        ok: false,
      });
    }
  });

  it("connecteur absent ou mal formé : la commande reste lisible (connector.add_failed invalid_connector)", () => {
    for (const connector of [undefined, null, "x", 3, [], { name: 4 }]) {
      const result = parse({ type: "connector.add", requestId: "req-1", connector });
      expect(result).toMatchObject({
        ok: true,
        command: { kind: "addConnector", requestId: "req-1" },
      });
    }
  });
});

describe("connector.login et connector.remove (#290)", () => {
  it("login : nom conforme", () => {
    expect(parse({ type: "connector.login", name: "claude.ai Figma" })).toEqual({
      ok: true,
      command: { kind: "loginConnector", name: "claude.ai Figma" },
    });
  });

  it("login : nom illisible ou non conforme : error", () => {
    for (const name of [undefined, "", 3, "a\nb", "x".repeat(500)]) {
      expect(parse({ type: "connector.login", name })).toMatchObject({ ok: false });
    }
  });

  it("remove : requestId et nom conformes", () => {
    expect(parse({ type: "connector.remove", requestId: "req-9", name: "github" })).toEqual({
      ok: true,
      command: { kind: "removeConnector", requestId: "req-9", name: "github" },
    });
    expect(parse({ type: "connector.remove", requestId: "", name: "github" })).toMatchObject({
      ok: false,
    });
    expect(parse({ type: "connector.remove", requestId: "req-9", name: "" })).toMatchObject({
      ok: false,
    });
  });
});

describe("commandes supprimées par #290", () => {
  it("tools.store_secrets et tools.probe : type de commande inconnu", () => {
    expect(parse({ type: "tools.store_secrets", requestId: "r", entries: [] })).toMatchObject({
      ok: false,
      error: "type de commande inconnu",
    });
    expect(parse({ type: "tools.probe", requestId: "r", url: "https://a.b" })).toMatchObject({
      ok: false,
      error: "type de commande inconnu",
    });
  });

  it("tool.link : le champ method n'existe plus, il est ignoré", () => {
    const result = parse({
      type: "tool.link",
      tool: { kind: "plugin", id: "p", name: "P", path: "acme" },
      method: "oauth",
    });
    expect(result).toEqual({
      ok: true,
      command: { kind: "linkTool", tool: { kind: "plugin", id: "p", name: "P", path: "acme" } },
    });
  });

  it("tool.link d'un connecteur : refusé (les connecteurs viennent de Claude Code)", () => {
    expect(
      parse({
        type: "tool.link",
        tool: { kind: "connector", id: "slack", name: "S", transport: "http", url: "https://a.b" },
      }),
    ).toMatchObject({ ok: false });
  });

  it("task.assign : connectorLevels n'est plus lu (ignoré)", () => {
    const result = parse({
      type: "task.assign",
      taskId: "t1",
      attemptId: "at-1",
      agent: {
        id: "a1",
        name: "Ada",
        systemPrompt: "",
        allowedTools: ["Read"],
        toolApproval: "ask_always",
        model: "",
        connectorLevels: { github: "auto" },
      },
      workingDirectory: "projet",
      prompt: "go",
    });
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toContain("connectorLevels");
  });
});

describe("connector.trust (#297)", () => {
  it("nom et booléen valides : commande trustConnector", () => {
    expect(parse({ type: "connector.trust", name: "claude.ai Figma", trusted: true })).toEqual({
      ok: true,
      command: { kind: "trustConnector", name: "claude.ai Figma", trusted: true },
    });
    expect(parse({ type: "connector.trust", name: "figma", trusted: false })).toMatchObject({
      ok: true,
      command: { trusted: false },
    });
  });

  it("nom non conforme ou trusted non booléen : refusé", () => {
    for (const name of [undefined, "", " figma", "fi\u0000gma", "x".repeat(101), 3]) {
      expect(parse({ type: "connector.trust", name, trusted: true })).toMatchObject({ ok: false });
    }
    for (const trusted of [undefined, "true", 1, null]) {
      expect(parse({ type: "connector.trust", name: "figma", trusted })).toMatchObject({
        ok: false,
      });
    }
  });
});
