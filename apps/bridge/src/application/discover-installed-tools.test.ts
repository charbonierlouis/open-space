import { MAX_DISCOVERED_TOOLS, MAX_DISCOVERED_TOOL_ORIGINS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { PluginInstall } from "../domain/tools/discovery/server-declaration";
import { createDiscoveryHarness } from "../testing/discovery-harness";
import { PLUGINS_ROOT } from "../testing/tool-harness";
import { MAX_CONFIG_FILE_BYTES } from "./discover-installed-tools";

const CONNECTION = "c1";
const INSTALLED = `${PLUGINS_ROOT}/cache/acme-market/acme-tools/1.2.0`;
const install = (installPath: string | undefined): PluginInstall => ({
  plugin: "acme-tools@acme-market",
  version: "1.2.0",
  ...(installPath === undefined ? {} : { installPath }),
});

describe("DiscoverInstalledTools : source et états (#290, plugins seulement)", () => {
  it("aucune source : un seul état `absent`, aucune entrée, rien de tronqué", async () => {
    const h = createDiscoveryHarness();
    expect(await h.core.discover.execute(CONNECTION)).toEqual({
      sources: [{ source: "claude_code_plugins", state: "absent" }],
      entries: [],
      truncated: false,
    });
  });

  it("une lecture en échec donne son état", async () => {
    const h = createDiscoveryHarness();
    h.reader.plugins = { state: "unreadable" };
    const outcome = await h.core.discover.execute(CONNECTION);
    expect(outcome.sources).toEqual([{ source: "claude_code_plugins", state: "unreadable" }]);
    expect(outcome.entries).toEqual([]);
  });

  it("un lecteur qui lève : `unreadable`, aucun message n'est journalisé", async () => {
    const h = createDiscoveryHarness();
    h.reader.failWith = new Error("Unexpected token FAUXSECRET0001 in JSON");
    const outcome = await h.core.discover.execute(CONNECTION);
    expect(outcome.sources).toEqual([{ source: "claude_code_plugins", state: "unreadable" }]);
    const logged = JSON.stringify([
      h.tools.logger.infos,
      h.tools.logger.errors,
      h.tools.logger.causes,
    ]);
    expect(logged).not.toContain("FAUXSECRET0001");
  });

  it("lecture bornée : la taille maximale par fichier est transmise", async () => {
    const h = createDiscoveryHarness();
    await h.core.discover.execute(CONNECTION);
    expect(h.reader.calls).toEqual(["plugins"]);
    expect(h.reader.limits.every((limit) => limit.maxBytes === MAX_CONFIG_FILE_BYTES)).toBe(true);
  });
});

describe("DiscoverInstalledTools : plugins", () => {
  it("plugin dans le dossier des plugins du bridge : importable, chemin RELATIF", async () => {
    const h = createDiscoveryHarness();
    h.tools.fs.addDir(INSTALLED);
    h.reader.plugins = { state: "ok", value: [install(INSTALLED)] };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries).toEqual([
      {
        entryId: "entry-1",
        origins: [{ source: "claude_code_plugins" }],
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

  it("plafonne les entrées à MAX_DISCOVERED_TOOLS : `truncated`", async () => {
    const h = createDiscoveryHarness();
    h.reader.plugins = {
      state: "ok",
      value: Array.from({ length: MAX_DISCOVERED_TOOLS + 5 }, (_v, i) => ({
        plugin: `p${i}@m`,
        installPath: `/x/p${i}`,
      })),
    };
    const outcome = await h.core.discover.execute(CONNECTION);
    expect(outcome.entries).toHaveLength(MAX_DISCOVERED_TOOLS);
    expect(outcome.truncated).toBe(true);
    expect(MAX_DISCOVERED_TOOL_ORIGINS).toBeGreaterThan(0);
  });

  it("des identifiants d'entrée distincts, fournis par le port", async () => {
    const h = createDiscoveryHarness();
    h.reader.plugins = {
      state: "ok",
      value: [
        { plugin: "a@m", installPath: "/x/a" },
        { plugin: "b@m", installPath: "/x/b" },
      ],
    };
    const { entries } = await h.core.discover.execute(CONNECTION);
    expect(entries.map((e) => e.entryId)).toEqual(["entry-1", "entry-2"]);
  });
});

describe("DiscoverInstalledTools : une seule découverte par connexion", () => {
  it("une demande pendant la lecture reçoit la même réponse, sans seconde lecture", async () => {
    const h = createDiscoveryHarness();
    const open = h.reader.hold();
    const first = h.core.discover.execute(CONNECTION);
    const second = h.core.discover.execute(CONNECTION);
    open();
    const [a, b] = await Promise.all([first, second]);
    expect(b).toBe(a);
    expect(h.reader.calls).toHaveLength(1);
  });

  it("une fois terminée, une nouvelle demande relit", async () => {
    const h = createDiscoveryHarness();
    await h.core.discover.execute(CONNECTION);
    await h.core.discover.execute(CONNECTION);
    expect(h.reader.calls).toHaveLength(2);
  });

  it("deux connexions lisent indépendamment", async () => {
    const h = createDiscoveryHarness();
    const open = h.reader.hold();
    const a = h.core.discover.execute("c1");
    const b = h.core.discover.execute("c2");
    open();
    await Promise.all([a, b]);
    expect(h.reader.calls).toHaveLength(2);
  });
});
