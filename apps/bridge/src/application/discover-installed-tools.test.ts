import {
  DISCOVERY_ENTRY_TTL_MS,
  MAX_DISCOVERED_TOOL_ORIGINS,
  MAX_DISCOVERED_TOOLS,
  MAX_DISCOVERY_SOURCE_REPORTS,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { ServerDeclaration } from "../domain/tools/discovery/server-declaration";
import { createDiscoveryHarness, SHOP_DIRECTORY } from "../testing/discovery-harness";
import { PLUGINS_ROOT } from "../testing/tool-harness";
import { MAX_CONFIG_FILE_BYTES } from "./discover-installed-tools";

const server = (name: string, over: Partial<ServerDeclaration> = {}): ServerDeclaration => ({
  name,
  ...over,
});
const http = (name: string, url: string) => server(name, { type: "http", url });
const CONNECTION = "c1";

describe("DiscoverInstalledTools — sources et états", () => {
  it("aucune source : quatre états `absent`, aucune entrée, rien de tronqué", async () => {
    const h = createDiscoveryHarness();
    expect(await h.core.discover.execute(CONNECTION)).toEqual({
      sources: [
        { source: "claude_code_user", state: "absent" },
        { source: "claude_code_project", state: "absent" },
        { source: "claude_code_plugins", state: "absent" },
        { source: "claude_desktop", state: "absent" },
      ],
      entries: [],
      truncated: false,
    });
  });

  it("liste les serveurs de chaque source, avec leur origine (nom du projet, jamais son chemin)", async () => {
    const h = createDiscoveryHarness();
    h.reader.claudeJson = {
      state: "ok",
      value: {
        user: [http("stripe", "https://mcp.stripe.example.invalid/mcp")],
        projects: [
          {
            path: "/home/alice/work/shop",
            servers: [server("shop-db", { command: "uvx", args: ["mcp-server-sqlite"] })],
          },
        ],
      },
    };
    h.reader.projectMcp.set(SHOP_DIRECTORY, {
      state: "ok",
      value: [http("team-docs", "https://docs.example.invalid/mcp")],
    });
    h.reader.desktop = {
      state: "ok",
      value: [server("filesystem", { command: "npx", args: ["-y", "server-fs"] })],
    };
    const outcome = await h.core.discover.execute(CONNECTION);
    expect(outcome.sources.map((s) => [s.source, s.state])).toEqual([
      ["claude_code_user", "ok"],
      ["claude_code_project", "ok"],
      ["claude_code_plugins", "absent"],
      ["claude_desktop", "ok"],
    ]);
    expect(outcome.entries.map((e) => [e.importable && e.tool.name, e.origins])).toEqual([
      ["stripe", [{ source: "claude_code_user" }]],
      ["shop-db", [{ source: "claude_code_project", project: "shop" }]],
      ["team-docs", [{ source: "claude_code_project", project: "shop" }]],
      ["filesystem", [{ source: "claude_desktop" }]],
    ]);
    expect(JSON.stringify(outcome)).not.toContain("/home/alice");
  });

  it("une source en échec donne son état sans empêcher les autres", async () => {
    const h = createDiscoveryHarness();
    h.reader.claudeJson = { state: "invalid" };
    h.reader.desktop = { state: "ok", value: [http("a", "https://a.example/mcp")] };
    h.reader.plugins = { state: "unreadable" };
    const outcome = await h.core.discover.execute(CONNECTION);
    expect(outcome.sources.map((s) => [s.source, s.state])).toEqual([
      ["claude_code_user", "invalid"],
      ["claude_code_project", "invalid"],
      ["claude_code_plugins", "unreadable"],
      ["claude_desktop", "ok"],
    ]);
    expect(outcome.entries).toHaveLength(1);
  });

  it("un lecteur qui lève : source `unreadable`, les autres sont lues, aucun message n'est journalisé", async () => {
    const h = createDiscoveryHarness();
    h.reader.failWith = new Error("Unexpected token FAUXSECRET0001 in JSON");
    const outcome = await h.core.discover.execute(CONNECTION);
    expect(outcome.sources.every((s) => s.state === "unreadable")).toBe(true);
    const logged = JSON.stringify([
      h.tools.logger.infos,
      h.tools.logger.errors,
      h.tools.logger.causes,
    ]);
    expect(logged).not.toContain("FAUXSECRET0001");
  });

  it("`.mcp.json` d'un projet : absent = aucun état ; illisible, invalide ou trop gros = un état avec le nom du projet", async () => {
    const h = createDiscoveryHarness();
    h.projects.projects = [
      { name: "a", directory: "/ws/a" },
      { name: "b", directory: "/ws/b" },
      { name: "c", directory: "/ws/c" },
      { name: "d", directory: "/ws/d" },
    ];
    h.reader.projectMcp.set("/ws/b", { state: "invalid" });
    h.reader.projectMcp.set("/ws/c", { state: "too_large" });
    h.reader.projectMcp.set("/ws/d", { state: "unreadable" });
    const { sources } = await h.core.discover.execute(CONNECTION);
    expect(sources.slice(4)).toEqual([
      { source: "claude_code_project", state: "invalid", project: "b" },
      { source: "claude_code_project", state: "too_large", project: "c" },
      { source: "claude_code_project", state: "unreadable", project: "d" },
    ]);
  });

  it("lecture bornée : la taille maximale par fichier est transmise à chaque lecture", async () => {
    const h = createDiscoveryHarness();
    await h.core.discover.execute(CONNECTION);
    expect(h.reader.calls).toEqual(["claude.json", `mcp:${SHOP_DIRECTORY}`, "plugins", "desktop"]);
    expect(h.reader.limits.every((limit) => limit.maxBytes === MAX_CONFIG_FILE_BYTES)).toBe(true);
    expect(MAX_CONFIG_FILE_BYTES).toBeGreaterThan(0);
  });

  it("les projets connus sont ceux de ListProjects : liste tronquée = réponse tronquée", async () => {
    const h = createDiscoveryHarness();
    h.projects.truncated = true;
    expect((await h.core.discover.execute(CONNECTION)).truncated).toBe(true);
  });
});

describe("DiscoverInstalledTools — entrées", () => {
  it("fusionne les doublons entre sources (origines réunies) et suggère des identifiants distincts", async () => {
    const h = createDiscoveryHarness();
    h.reader.claudeJson = {
      state: "ok",
      value: {
        user: [
          http("stripe", "https://mcp.stripe.example.invalid/mcp"),
          server("github", { command: "npx", args: ["-y", "a"] }),
        ],
        projects: [],
      },
    };
    h.reader.desktop = {
      state: "ok",
      value: [
        http("Stripe", "https://mcp.stripe.example.invalid/mcp"),
        server("GitHub", { command: "npx", args: ["-y", "b"] }),
      ],
    };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries).toHaveLength(3);
    expect(entries[0]!.origins).toEqual([
      { source: "claude_code_user" },
      { source: "claude_desktop" },
    ]);
    const ids = entries.map((e) => (e.importable ? e.tool.id : undefined));
    expect(ids).toEqual(["stripe", "github", "github-2"]);
  });

  it("l'identifiant suggéré n'est jamais « browser »", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = { state: "ok", value: [http("browser", "https://b.example/mcp")] };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries[0]!.importable && entries[0]!.tool.id).not.toBe("browser");
  });

  it("entrée refusée : motif, sorte et nom seulement, sans commande ni URL", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = {
      state: "ok",
      value: [
        server("metachar", { command: "sh", args: ["-c", "a | b"] }),
        server("ws-server", { type: "ws", url: "wss://ws.example.invalid/mcp" }),
        server("sdk-only", { type: "sdk" }),
      ],
    };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      importable: false,
      refusal: "shell_metacharacter",
      kind: "connector",
      name: "metachar",
      transport: "stdio",
    });
    expect(entries[1]).toMatchObject({ importable: false, refusal: "unsupported_transport" });
    expect(JSON.stringify(entries)).not.toMatch(/wss?:|a \| b/);
  });

  it("plafonne les entrées à MAX_DISCOVERED_TOOLS : `truncated`", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = {
      state: "ok",
      value: Array.from({ length: MAX_DISCOVERED_TOOLS + 5 }, (_v, i) =>
        http(`s${i}`, `https://h${i}.example/mcp`),
      ),
    };
    const outcome = await h.core.discover.execute(CONNECTION);
    expect(outcome.entries).toHaveLength(MAX_DISCOVERED_TOOLS);
    expect(outcome.truncated).toBe(true);
  });

  it("plafonne les états de source à MAX_DISCOVERY_SOURCE_REPORTS : `truncated`", async () => {
    const h = createDiscoveryHarness();
    h.projects.projects = Array.from({ length: 40 }, (_v, i) => ({
      name: `p${i}`,
      directory: `/ws/p${i}`,
    }));
    for (const project of h.projects.projects) {
      h.reader.projectMcp.set(project.directory, { state: "invalid" });
    }
    const outcome = await h.core.discover.execute(CONNECTION);
    expect(outcome.sources).toHaveLength(MAX_DISCOVERY_SOURCE_REPORTS);
    expect(outcome.truncated).toBe(true);
  });

  it("des identifiants d'entrée distincts, fournis par le port", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = {
      state: "ok",
      value: [http("a", "https://a.example/mcp"), http("b", "https://b.example/mcp")],
    };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries.map((e) => e.entryId)).toEqual(["entry-1", "entry-2"]);
  });
});

describe("DiscoverInstalledTools — plugins", () => {
  const INSTALLED = `${PLUGINS_ROOT}/cache/acme-market/acme-tools/1.2.0`;
  const install = (installPath: string | undefined) => ({
    plugin: "acme-tools@acme-market",
    version: "1.2.0",
    ...(installPath === undefined ? {} : { installPath }),
  });

  it("plugin dans le dossier des plugins du bridge : importable, chemin RELATIF", async () => {
    const h = createDiscoveryHarness();
    h.tools.fs.addDir(INSTALLED);
    h.reader.plugins = { state: "ok", value: [install(INSTALLED)] };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries).toEqual([
      {
        entryId: "entry-1",
        origins: [{ source: "claude_code_plugins" }],
        secretCount: 0,
        storableSecretCount: 0,
        plugin: "acme-tools@acme-market",
        pluginVersion: "1.2.0",
        importable: true,
        tool: {
          kind: "plugin",
          id: "acme-tools",
          name: "acme-tools",
          path: "cache/acme-market/acme-tools/1.2.0",
        },
      },
    ]);
  });

  it("le chemin réel décide : un lien vers l'extérieur est refusé, un lien vers l'intérieur accepté", async () => {
    const h = createDiscoveryHarness();
    h.tools.fs
      .addDir("/ailleurs/plugin")
      .addLink(`${PLUGINS_ROOT}/lien-sortant`, "/ailleurs/plugin")
      .addDir(INSTALLED)
      .addLink("/home/alice/lien-entrant", INSTALLED);
    h.reader.plugins = {
      state: "ok",
      value: [
        { ...install(`${PLUGINS_ROOT}/lien-sortant`), plugin: "out@m" },
        { ...install("/home/alice/lien-entrant"), plugin: "in@m" },
      ],
    };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries[0]).toMatchObject({ importable: false, refusal: "outside_plugins_root" });
    expect(entries[1]).toMatchObject({
      importable: true,
      tool: { path: "cache/acme-market/acme-tools/1.2.0" },
    });
  });

  it.each([
    ["hors du dossier des plugins (cas courant)", "/home/alice/.claude/plugins/cache/x/y/1.0"],
    ["introuvable", "/home/alice/.claude/plugins/absent"],
    ["le dossier des plugins lui-même", PLUGINS_ROOT],
  ])("plugin %s : outside_plugins_root, sans aucun chemin absolu", async (_label, path) => {
    const h = createDiscoveryHarness();
    h.tools.fs.addDir("/home/alice/.claude/plugins/cache/x/y/1.0");
    h.reader.plugins = { state: "ok", value: [install(path)] };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries[0]).toMatchObject({
      importable: false,
      refusal: "outside_plugins_root",
      kind: "plugin",
      name: "acme-tools",
      plugin: "acme-tools@acme-market",
      pluginVersion: "1.2.0",
    });
    expect(JSON.stringify(entries)).not.toContain("/home/alice");
    expect(JSON.stringify(entries)).not.toContain(PLUGINS_ROOT);
  });

  it("un fichier (pas un dossier) dans le dossier des plugins est refusé", async () => {
    const h = createDiscoveryHarness();
    h.tools.fs.addFile(`${PLUGINS_ROOT}/fichier`);
    h.reader.plugins = { state: "ok", value: [install(`${PLUGINS_ROOT}/fichier`)] };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries[0]).toMatchObject({ importable: false, refusal: "outside_plugins_root" });
  });

  it("plusieurs portées du même plugin : une entrée ; sans installPath : invalid_entry", async () => {
    const h = createDiscoveryHarness();
    h.reader.plugins = {
      state: "ok",
      value: [install("/x/a"), install("/x/b"), { plugin: "cassé@m" }],
    };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({ importable: false, refusal: "invalid_entry" });
  });
});

describe("DiscoverInstalledTools — une seule découverte par connexion", () => {
  it("une demande pendant la lecture reçoit la même réponse, sans seconde lecture", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = { state: "ok", value: [http("a", "https://a.example/mcp")] };
    const open = h.reader.hold();
    const first = h.core.discover.execute(CONNECTION);
    const second = h.core.discover.execute(CONNECTION);
    open();
    const [a, b] = await Promise.all([first, second]);
    expect(b).toBe(a);
    expect(h.reader.calls.filter((call) => call === "claude.json")).toHaveLength(1);
  });

  it("une fois terminée, une nouvelle demande relit (et remplace les anciens identifiants)", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = { state: "ok", value: [http("a", "https://a.example/mcp")] };
    await h.core.discover.execute(CONNECTION);
    await h.core.discover.execute(CONNECTION);
    expect(h.reader.calls.filter((call) => call === "claude.json")).toHaveLength(2);
  });

  it("deux connexions lisent indépendamment", async () => {
    const h = createDiscoveryHarness();
    const open = h.reader.hold();
    const a = h.core.discover.execute("c1");
    const b = h.core.discover.execute("c2");
    open();
    await Promise.all([a, b]);
    expect(h.reader.calls.filter((call) => call === "claude.json")).toHaveLength(2);
  });
});

describe("DiscoverInstalledTools — secrets", () => {
  it("jamais de valeur secrète dans la réponse ni dans les journaux (déclarations piégées)", async () => {
    const h = createDiscoveryHarness();
    h.reader.claudeJson = {
      state: "ok",
      value: {
        user: [
          server("github-env", {
            command: "npx",
            args: ["-y", "x"],
            env: { GITHUB_TOKEN: "ghp_FAUXENV0001" },
          }),
          server("api-headers", {
            type: "http",
            url: "https://api.example.invalid/mcp",
            headers: { Authorization: "Bearer sk-FAUXHEADER0002" },
          }),
          http(
            "query",
            "https://sse.example.invalid/sse?api_key=FAUXQUERY0004#access_token=FAUXFRAG0005",
          ),
          http("userinfo", "https://alice:FAUXPASSWORD0006@mcp.example.invalid/mcp"),
          server("args", { command: "npx", args: ["--token", "ghp_FAUXARGS0007"] }),
          server("args-url", {
            command: "npx",
            args: ["https://r.example.invalid/mcp?api_key=FAUXARGSURL0008"],
          }),
        ],
        projects: [],
      },
    };
    const outcome = await h.core.discover.execute(CONNECTION);
    const everything = JSON.stringify([
      outcome,
      h.tools.logger.infos,
      h.tools.logger.errors,
      h.tools.logger.causes,
    ]);
    expect(everything).not.toContain("FAUX");
    expect(outcome.entries.map((e) => e.secretCount)).toEqual([1, 1, 2, 1, 0, 0]);
  });
});

describe("DiscoverInstalledTools — correspondances en mémoire", () => {
  it("expirent après DISCOVERY_ENTRY_TTL_MS (horloge injectée)", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = {
      state: "ok",
      value: [server("a", { command: "npx", env: { T: "x" } })],
    };
    const { entries } = await h.core.discover.execute(CONNECTION);
    const entryId = entries[0]!.entryId;
    h.clock.advance(DISCOVERY_ENTRY_TTL_MS - 1);
    expect(h.core.registry.lookup(CONNECTION, entryId).state).toBe("found");
    h.clock.advance(1);
    expect(h.core.registry.lookup(CONNECTION, entryId).state).toBe("expired");
  });

  it("sont propres à la connexion et oubliées à sa fermeture", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = { state: "ok", value: [http("a", "https://a.example/mcp")] };
    const { entries } = await h.core.discover.execute(CONNECTION);
    const entryId = entries[0]!.entryId;
    expect(h.core.registry.lookup("autre", entryId).state).toBe("unknown");
    h.core.release(CONNECTION);
    expect(h.core.registry.lookup(CONNECTION, entryId).state).toBe("unknown");
  });

  it("une nouvelle découverte remplace les identifiants de la précédente", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = { state: "ok", value: [http("a", "https://a.example/mcp")] };
    const first = (await h.core.discover.execute(CONNECTION)).entries[0]!.entryId;
    await h.core.discover.execute(CONNECTION);
    expect(h.core.registry.lookup(CONNECTION, first).state).toBe("unknown");
  });
});

describe("DiscoverInstalledTools — correctifs de relecture (#148)", () => {
  it("storableSecretCount : seuls les en-têtes et variables littéraux, pas les parties retirées de l'URL", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = {
      state: "ok",
      value: [
        server("api", {
          type: "http",
          url: "https://u:p@a.example/mcp?token=t#f",
          headers: { Authorization: "Bearer ${T}", "X-Key": "k" },
        }),
        server("loc", { command: "npx", env: { A: "${A}", B: "b", C: "c" } }),
      ],
    };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries.map((e) => [e.secretCount, e.storableSecretCount])).toEqual([
      [5, 1],
      [3, 2],
    ]);
  });

  it("plus de MAX_DISCOVERED_TOOL_ORIGINS origines : origines coupées et `truncated`", async () => {
    const h = createDiscoveryHarness();
    h.reader.claudeJson = {
      state: "ok",
      value: {
        user: [],
        projects: Array.from({ length: MAX_DISCOVERED_TOOL_ORIGINS + 5 }, (_v, i) => ({
          path: `/home/alice/work/p${i}`,
          servers: [http("api", "https://a.example/mcp")],
        })),
      },
    };
    const outcome = await h.core.discover.execute(CONNECTION);
    expect(outcome.entries).toHaveLength(1);
    expect(outcome.entries[0]!.origins).toHaveLength(MAX_DISCOVERED_TOOL_ORIGINS);
    expect(outcome.truncated).toBe(true);
  });

  it("un dossier de plugin nommé `..x` est DANS le dossier des plugins", async () => {
    const h = createDiscoveryHarness();
    h.tools.fs.addDir(`${PLUGINS_ROOT}/..x`);
    h.reader.plugins = {
      state: "ok",
      value: [{ plugin: "dots@m", version: "1", installPath: `${PLUGINS_ROOT}/..x` }],
    };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries[0]).toMatchObject({ importable: true, tool: { kind: "plugin", path: "..x" } });
  });

  it("connexion fermée pendant la lecture : aucune correspondance n'est gardée", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = { state: "ok", value: [http("a", "https://a.example/mcp")] };
    const open = h.reader.hold();
    const pending = h.core.discover.execute(CONNECTION);
    h.core.release(CONNECTION);
    open();
    const { entries } = await pending;
    expect(h.core.registry.lookup(CONNECTION, entries[0]!.entryId).state).toBe("unknown");
  });

  it("chaque nouvelle découverte purge les correspondances expirées des autres connexions", async () => {
    const h = createDiscoveryHarness();
    h.reader.desktop = { state: "ok", value: [http("a", "https://a.example/mcp")] };
    const first = (await h.core.discover.execute("ancienne")).entries[0]!.entryId;
    h.clock.advance(DISCOVERY_ENTRY_TTL_MS);
    await h.core.discover.execute("recente");
    // Purgée : plus « expired » mais inconnue.
    expect(h.core.registry.lookup("ancienne", first).state).toBe("unknown");
  });
});
