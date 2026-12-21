import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeLogger } from "../../testing/fake-logger";
import { NodeWorkspaceFileSystem } from "../fs/node-workspace-file-system";
import { locateClaudeConfig } from "./claude-config-locations";
import { FileClaudeConfigReader } from "./file-claude-config-reader";

const FIXTURES = fileURLToPath(new URL("./fixtures/", import.meta.url));
const LIMITS = { maxBytes: 1024 * 1024 };

let home: string;
let logger: FakeLogger;

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "open-space-claude-config-"));
  logger = new FakeLogger();
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const reader = (env: NodeJS.ProcessEnv = {}) =>
  new FileClaudeConfigReader({
    fs: new NodeWorkspaceFileSystem(),
    locations: locateClaudeConfig({ home, env, platform: "linux" }),
    logger,
  });
const put = (target: string, fixture: string) => {
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(path.join(FIXTURES, fixture), target);
};
const PLUGINS = () => path.join(home, ".claude", "plugins", "installed_plugins.json");

describe("FileClaudeConfigReader — registre des plugins installés", () => {
  it("registre v2 ; version inconnue : `invalid` ; CLAUDE_CONFIG_DIR respecté", async () => {
    put(PLUGINS(), "installed-plugins.v2.json");
    const ok = await reader().readInstalledPlugins(LIMITS);
    expect(ok.state === "ok" && ok.value).toHaveLength(4);
    put(PLUGINS(), "installed-plugins.unknown-version.json");
    expect(await reader().readInstalledPlugins(LIMITS)).toEqual({ state: "invalid" });
    const dir = path.join(home, "autre");
    put(path.join(dir, "plugins", "installed_plugins.json"), "installed-plugins.v1-legacy.json");
    const moved = await reader({ CLAUDE_CONFIG_DIR: dir }).readInstalledPlugins(LIMITS);
    expect(moved.state === "ok" && moved.value).toHaveLength(1);
  });

  it("fichier absent : `absent`, rien n'est journalisé", async () => {
    expect(await reader().readInstalledPlugins(LIMITS)).toEqual({ state: "absent" });
    expect(logger.infos).toEqual([]);
  });

  it.each(["installed-plugins.invalid.txt"])(
    "JSON invalide (%s) : `invalid`, avec le chemin de la source mais jamais un extrait ni le message de JSON.parse",
    async (fixture) => {
      put(PLUGINS(), fixture);
      expect(await reader().readInstalledPlugins(LIMITS)).toEqual({ state: "invalid" });
      const logged = JSON.stringify([logger.infos, logger.errors, logger.causes]);
      expect(logged).toContain("invalid");
      expect(logged).not.toContain("FAUX");
      expect(logged).not.toMatch(/Unexpected|Expected|at position|is not valid/);
    },
  );

  it("un BOM en tête est toléré", async () => {
    mkdirSync(path.dirname(PLUGINS()), { recursive: true });
    writeFileSync(PLUGINS(), `\uFEFF${JSON.stringify({ version: 2, plugins: {} })}`);
    expect((await reader().readInstalledPlugins(LIMITS)).state).toBe("ok");
  });

  it("fichier plus gros que la borne : `too_large`, rien n'en est lu", async () => {
    put(PLUGINS(), "installed-plugins.v2.json");
    const size = statSync(PLUGINS()).size;
    expect(await reader().readInstalledPlugins({ maxBytes: size - 1 })).toEqual({
      state: "too_large",
    });
    expect((await reader().readInstalledPlugins({ maxBytes: size })).state).toBe("ok");
  });

  it("un dossier à la place du fichier : `unreadable`", async () => {
    mkdirSync(PLUGINS(), { recursive: true });
    expect(await reader().readInstalledPlugins(LIMITS)).toEqual({ state: "unreadable" });
  });

  it("droits insuffisants : `unreadable`", async () => {
    put(PLUGINS(), "installed-plugins.v2.json");
    chmodSync(PLUGINS(), 0o000);
    // L'administrateur lit tout : le test ne vaut que pour un utilisateur ordinaire.
    const result = await reader().readInstalledPlugins(LIMITS);
    if (process.getuid?.() === 0) expect(result.state).toBe("ok");
    else expect(result).toEqual({ state: "unreadable" });
  });

  it("suit un lien symbolique du fichier de l'utilisateur (gestionnaires de fichiers de configuration)", async () => {
    put(path.join(home, "dotfiles", "plugins.json"), "installed-plugins.v2.json");
    mkdirSync(path.dirname(PLUGINS()), { recursive: true });
    symlinkSync(path.join(home, "dotfiles", "plugins.json"), PLUGINS());
    expect((await reader().readInstalledPlugins(LIMITS)).state).toBe("ok");
  });
});

/** Instantané du dossier : chemins, contenus et dates de modification. */
function snapshot(directory: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        result[full] = `${statSync(full).mtimeMs}:${readFileSync(full, "utf8")}`;
      }
    }
  };
  walk(directory);
  return result;
}

describe("FileClaudeConfigReader — lecture seule", () => {
  it("n'écrit, ne crée et ne modifie aucun fichier de configuration de Claude", async () => {
    put(PLUGINS(), "installed-plugins.v2.json");
    const before = snapshot(home);
    await reader().readInstalledPlugins(LIMITS);
    expect(snapshot(home)).toEqual(before);
  });
});

describe("FileClaudeConfigReader — Claude Desktop", () => {
  const DESKTOP = () => path.join(home, "Desktop", "claude_desktop_config.json");
  const desktopReader = () =>
    new FileClaudeConfigReader({
      fs: new NodeWorkspaceFileSystem(),
      locations: { installedPlugins: PLUGINS(), desktopConfig: DESKTOP() },
      logger,
    });
  const write = (text: string) => {
    mkdirSync(path.dirname(DESKTOP()), { recursive: true });
    writeFileSync(DESKTOP(), text);
  };
  const config = JSON.stringify({ mcpServers: { yt: { command: "/bin/yt" } } });

  it("fichier valide : `ok` avec les déclarations", async () => {
    write(config);
    const r = await desktopReader().readDesktopConfig(LIMITS);
    expect(r.state === "ok" && r.value.declarations.map((d) => d.name)).toEqual(["yt"]);
  });

  it("BOM UTF-8 toléré", async () => {
    write(`\uFEFF${config}`);
    expect((await desktopReader().readDesktopConfig(LIMITS)).state).toBe("ok");
  });

  it("absent, dossier, trop gros, invalide : leur état, sans extrait journalisé", async () => {
    expect(await desktopReader().readDesktopConfig(LIMITS)).toEqual({ state: "absent" });
    mkdirSync(DESKTOP(), { recursive: true });
    expect(await desktopReader().readDesktopConfig(LIMITS)).toEqual({ state: "unreadable" });
    rmSync(DESKTOP(), { recursive: true });
    write(config);
    expect(await desktopReader().readDesktopConfig({ maxBytes: 5 })).toEqual({
      state: "too_large",
    });
    write("{ FAUX");
    expect(await desktopReader().readDesktopConfig(LIMITS)).toEqual({ state: "invalid" });
    write("[]");
    expect(await desktopReader().readDesktopConfig(LIMITS)).toEqual({ state: "invalid" });
    const logged = JSON.stringify([logger.infos, logger.errors, logger.causes]);
    expect(logged).not.toContain("FAUX");
    expect(logged).not.toMatch(/Unexpected|Expected|at position|is not valid/);
  });

  it("plateforme sans Claude Desktop : `unsupported`, aucun fichier lu", async () => {
    const r = new FileClaudeConfigReader({
      fs: new NodeWorkspaceFileSystem(),
      locations: { installedPlugins: PLUGINS(), desktopConfig: undefined },
      logger,
    });
    expect(await r.readDesktopConfig(LIMITS)).toEqual({ state: "unsupported" });
  });
});
