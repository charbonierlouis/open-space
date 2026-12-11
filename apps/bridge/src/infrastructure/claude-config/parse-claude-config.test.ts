import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseClaudeJson } from "./parse-claude-json";
import { parseInstalledPlugins } from "./parse-installed-plugins";
import { parseMcpServersFile } from "./parse-mcp-servers-file";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

describe("parseClaudeJson — ~/.claude.json", () => {
  it("fixture valide : serveurs de l'utilisateur et des projets (le reste du fichier est ignoré)", () => {
    const content = parseClaudeJson(fixture("claude-json.valid.json"));
    expect(content?.user.map((s) => [s.name, s.type])).toEqual([
      ["fs-local", "stdio"],
      ["legacy-stdio", undefined],
      ["stripe", "http"],
      ["old-sse", "sse"],
      ["ws-server", "ws"],
      ["sdk-only", "sdk"],
    ]);
    expect(content?.user[0]).toEqual({
      name: "fs-local",
      type: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem", "/home/alice/work"],
      env: {},
    });
    // Seuls les projets qui déclarent des serveurs sont gardés.
    expect(content?.projects).toEqual([
      {
        path: "/home/alice/work/shop",
        servers: [
          {
            name: "shop-db",
            type: "stdio",
            command: "uvx",
            args: ["mcp-server-sqlite", "--db-path", "./shop.db"],
          },
        ],
      },
    ]);
  });

  it("champs manquants : ni serveur ni projet", () => {
    expect(parseClaudeJson(fixture("claude-json.no-mcp.json"))).toEqual({ user: [], projects: [] });
  });

  it("fixture piégée : env, en-têtes, headersHelper et URL lus tels quels (les secrets sont triés plus loin)", () => {
    const user = parseClaudeJson(fixture("claude-json.trapped.json"))?.user ?? [];
    const byName = Object.fromEntries(user.map((s) => [s.name, s]));
    expect(byName["github-env"]?.env).toEqual({
      GITHUB_PERSONAL_ACCESS_TOKEN: "ghp_FAUXFAUXFAUXFAUXFAUXFAUXFAUXFAUX0001",
    });
    expect(Object.keys(byName["api-headers"]?.headers ?? {})).toEqual([
      "Authorization",
      "X-Api-Key",
    ]);
    expect(byName["headers-helper"]?.hasHeadersHelper).toBe(true);
    expect(byName["headers-helper"]).not.toHaveProperty("headersHelper");
    expect(byName["ftp-transport"]).toMatchObject({
      type: "ftp",
      url: "ftp://files.example.invalid/mcp",
    });
    expect(byName["env-reference-only"]?.url).toBe(
      "${API_BASE_URL:-https://api.example.invalid}/mcp",
    );
  });

  it("champ du mauvais type : `malformed`, sans en garder la valeur", () => {
    const content = parseClaudeJson({
      mcpServers: {
        a: { command: 42 },
        b: { command: "npx", args: ["ok", 3] },
        c: "texte",
        d: { type: 1, url: "https://x" },
        e: { command: "npx", env: { A: "1", B: 2 } },
      },
    });
    const [a, b, c, d, e] = content!.user;
    expect([a, b, c, d].map((s) => s?.malformed)).toEqual([true, true, true, true]);
    expect(JSON.stringify([a, b, c, d])).not.toContain("42");
    expect(e).toEqual({ name: "e", command: "npx", env: { A: "1" } });
  });

  it.each([null, [], "texte", 3, { mcpServers: [] }, { mcpServers: "x" }, { projects: [] }])(
    "forme inattendue (%j) : refusée",
    (data) => {
      expect(parseClaudeJson(data)).toBeUndefined();
    },
  );
});

describe("parseMcpServersFile — .mcp.json et claude_desktop_config.json", () => {
  it("`.mcp.json` valide : les quatre serveurs, dont `${VAR}` laissée intacte", () => {
    const servers = parseMcpServersFile(fixture("mcp-json.valid.json"));
    expect(servers?.map((s) => s.name)).toEqual(["team-docs", "team-sse", "team-stdio", "stripe"]);
    expect(servers?.[2]?.args).toEqual([
      "-y",
      "@acme/mcp-server",
      "--root",
      "${CLAUDE_PROJECT_DIR:-.}",
    ]);
  });

  it("sans serveur, ou sans clé `mcpServers` (Claude Desktop sans MCP) : liste vide", () => {
    expect(parseMcpServersFile(fixture("mcp-json.no-servers.json"))).toEqual([]);
    expect(parseMcpServersFile(fixture("claude-desktop-config.no-mcp.json"))).toEqual([]);
  });

  it("Claude Desktop : les noms avec espaces sont conservés", () => {
    const servers = parseMcpServersFile(fixture("claude-desktop-config.valid.json"));
    expect(servers?.map((s) => s.name)).toEqual(["filesystem", "stripe", "Mon serveur"]);
  });

  it("fixtures piégées : lues sans erreur", () => {
    expect(parseMcpServersFile(fixture("mcp-json.trapped.json"))).toHaveLength(6);
    expect(parseMcpServersFile(fixture("claude-desktop-config.trapped.json"))).toHaveLength(7);
  });

  it.each([null, [], "x", { mcpServers: [] }, { mcpServers: 3 }])(
    "forme inattendue (%j) : refusée",
    (data) => {
      expect(parseMcpServersFile(data)).toBeUndefined();
    },
  );
});

describe("parseInstalledPlugins — registre des plugins installés", () => {
  it.each(["", "   ", "\t\n"])("version vide ou d'espaces (%j) : ignorée", (version) => {
    const installs = parseInstalledPlugins({
      version: 2,
      plugins: { "p@m": [{ scope: "user", installPath: "/x", version }] },
    });
    expect(installs).toEqual([{ plugin: "p@m", installPath: "/x" }]);
  });

  it("version rognée", () => {
    const installs = parseInstalledPlugins({
      version: 2,
      plugins: { "p@m": [{ scope: "user", installPath: "/x", version: " 1.0 " }] },
    });
    expect(installs).toEqual([{ plugin: "p@m", installPath: "/x", version: "1.0" }]);
  });

  it("v2 : une installation par portée, `nom@marketplace`, version et chemin (qui ne quittera pas le bridge)", () => {
    const installs = parseInstalledPlugins(fixture("installed-plugins.v2.json"));
    expect(installs).toEqual([
      {
        plugin: "acme-tools@acme-market",
        version: "1.2.0",
        installPath: "/home/alice/.claude/plugins/cache/acme-market/acme-tools/1.2.0",
      },
      {
        plugin: "inline-tools@acme-market",
        version: "0.3.0",
        installPath: "/home/alice/.claude/plugins/cache/acme-market/inline-tools/0.3.0",
      },
      {
        plugin: "inline-tools@acme-market",
        version: "0.3.0",
        installPath: "/home/alice/.claude/plugins/cache/acme-market/inline-tools/0.3.0",
      },
      { plugin: "bad record@acme-market" },
    ]);
  });

  it("v1 (ancien format) : un enregistrement par plugin", () => {
    expect(parseInstalledPlugins(fixture("installed-plugins.v1-legacy.json"))).toEqual([
      {
        plugin: "acme-tools@acme-market",
        version: "1.1.0",
        installPath: "/home/alice/.claude/plugins/cache/acme-market/acme-tools/1.1.0",
      },
    ]);
  });

  it("version inconnue : refusée (état `invalid`)", () => {
    expect(
      parseInstalledPlugins(fixture("installed-plugins.unknown-version.json")),
    ).toBeUndefined();
  });

  it.each([
    null,
    [],
    {},
    { version: 2 },
    { version: 2, plugins: [] },
    { version: "2", plugins: {} },
    { plugins: {} },
  ])("enveloppe inattendue (%j) : refusée", (data) => {
    expect(parseInstalledPlugins(data)).toBeUndefined();
  });

  it("un chemin non absolu est écarté (il ne désigne rien de sûr)", () => {
    expect(
      parseInstalledPlugins({
        version: 2,
        plugins: { "p@m": [{ installPath: "relatif/x", version: "1" }] },
      }),
    ).toEqual([{ plugin: "p@m", version: "1" }]);
  });
});
