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
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeLogger } from "../../testing/fake-logger";
import { NodeWorkspaceFileSystem } from "../fs/node-workspace-file-system";
import { locateClaudeConfig } from "./claude-config-locations";
import { FileClaudeConfigReader } from "./file-claude-config-reader";

const FIXTURES = new URL("./fixtures/", import.meta.url).pathname;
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
const CLAUDE_JSON = () => path.join(home, ".claude.json");
const DESKTOP = () => path.join(home, ".config", "Claude", "claude_desktop_config.json");
const PLUGINS = () => path.join(home, ".claude", "plugins", "installed_plugins.json");

describe("FileClaudeConfigReader — ~/.claude.json", () => {
  it("lit le fichier de l'utilisateur", async () => {
    put(CLAUDE_JSON(), "claude-json.valid.json");
    const result = await reader().readClaudeJson(LIMITS);
    expect(result.state).toBe("ok");
    expect(result.state === "ok" && result.value.user).toHaveLength(6);
  });

  it("respecte CLAUDE_CONFIG_DIR (et ignore ~/.claude.json)", async () => {
    const dir = path.join(home, "autre");
    put(path.join(dir, ".claude.json"), "claude-json.no-mcp.json");
    put(CLAUDE_JSON(), "claude-json.valid.json");
    const result = await reader({ CLAUDE_CONFIG_DIR: dir }).readClaudeJson(LIMITS);
    expect(result).toEqual({ state: "ok", value: { user: [], projects: [] } });
  });

  it("fichier absent : `absent`, rien n'est journalisé", async () => {
    expect(await reader().readClaudeJson(LIMITS)).toEqual({ state: "absent" });
    expect(logger.infos).toEqual([]);
  });

  it.each(["claude-json.invalid.txt", "claude-json.empty.txt"])(
    "JSON invalide (%s) : `invalid`, avec le chemin de la source mais jamais un extrait ni le message de JSON.parse",
    async (fixture) => {
      put(CLAUDE_JSON(), fixture);
      expect(await reader().readClaudeJson(LIMITS)).toEqual({ state: "invalid" });
      const logged = JSON.stringify([logger.infos, logger.errors, logger.causes]);
      expect(logged).toContain(CLAUDE_JSON().replaceAll("\\", "\\\\"));
      expect(logged).toContain("invalid");
      expect(logged).not.toContain("FAUX");
      expect(logged).not.toMatch(/Unexpected|Expected|at position|is not valid/);
    },
  );

  it("forme inattendue : `invalid`", async () => {
    writeFileSync(CLAUDE_JSON(), JSON.stringify({ mcpServers: [] }));
    expect(await reader().readClaudeJson(LIMITS)).toEqual({ state: "invalid" });
  });

  it("un BOM en tête est toléré", async () => {
    writeFileSync(CLAUDE_JSON(), `\uFEFF${JSON.stringify({ mcpServers: {} })}`);
    expect((await reader().readClaudeJson(LIMITS)).state).toBe("ok");
  });

  it("fichier plus gros que la borne : `too_large`, rien n'en est lu", async () => {
    put(CLAUDE_JSON(), "claude-json.valid.json");
    const size = statSync(CLAUDE_JSON()).size;
    expect(await reader().readClaudeJson({ maxBytes: size - 1 })).toEqual({ state: "too_large" });
    expect((await reader().readClaudeJson({ maxBytes: size })).state).toBe("ok");
  });

  it("un dossier à la place du fichier : `unreadable`", async () => {
    mkdirSync(CLAUDE_JSON());
    expect(await reader().readClaudeJson(LIMITS)).toEqual({ state: "unreadable" });
  });

  it("droits insuffisants : `unreadable`", async () => {
    put(CLAUDE_JSON(), "claude-json.valid.json");
    chmodSync(CLAUDE_JSON(), 0o000);
    // L'administrateur lit tout : le test ne vaut que pour un utilisateur ordinaire.
    const result = await reader().readClaudeJson(LIMITS);
    if (process.getuid?.() === 0) expect(result.state).toBe("ok");
    else expect(result).toEqual({ state: "unreadable" });
  });

  it("suit un lien symbolique du fichier de l'utilisateur (gestionnaires de fichiers de configuration)", async () => {
    put(path.join(home, "dotfiles", "claude.json"), "claude-json.no-mcp.json");
    symlinkSync(path.join(home, "dotfiles", "claude.json"), CLAUDE_JSON());
    expect((await reader().readClaudeJson(LIMITS)).state).toBe("ok");
  });
});

describe("FileClaudeConfigReader — .mcp.json d'un projet", () => {
  const project = () => path.join(home, "ws", "shop");

  it("lit le `.mcp.json` à la racine du projet ; absent : `absent`", async () => {
    mkdirSync(project(), { recursive: true });
    expect(await reader().readProjectMcp(project(), LIMITS)).toEqual({ state: "absent" });
    put(path.join(project(), ".mcp.json"), "mcp-json.valid.json");
    const result = await reader().readProjectMcp(project(), LIMITS);
    expect(result.state === "ok" && result.value.map((s) => s.name)).toEqual([
      "team-docs",
      "team-sse",
      "team-stdio",
      "stripe",
    ]);
  });

  it("refuse un `.mcp.json` qui est un lien symbolique (le dossier d'un projet est écrit par les agents)", async () => {
    mkdirSync(project(), { recursive: true });
    put(path.join(home, "secret.json"), "mcp-json.valid.json");
    symlinkSync(path.join(home, "secret.json"), path.join(project(), ".mcp.json"));
    expect(await reader().readProjectMcp(project(), LIMITS)).toEqual({ state: "unreadable" });
  });

  it("JSON invalide : `invalid`, sans extrait dans le journal", async () => {
    put(path.join(project(), ".mcp.json"), "mcp-json.invalid.txt");
    expect(await reader().readProjectMcp(project(), LIMITS)).toEqual({ state: "invalid" });
    expect(JSON.stringify([logger.infos, logger.errors])).not.toContain("FAUX");
  });
});

describe("FileClaudeConfigReader — Claude Desktop et plugins", () => {
  it("Claude Desktop sous Linux : ~/.config/Claude/ ; absent sinon", async () => {
    expect(await reader().readDesktopConfig(LIMITS)).toEqual({ state: "absent" });
    put(DESKTOP(), "claude-desktop-config.valid.json");
    const result = await reader().readDesktopConfig(LIMITS);
    expect(result.state === "ok" && result.value).toHaveLength(3);
  });

  it("système sans emplacement connu : `absent`", async () => {
    const other = new FileClaudeConfigReader({
      fs: new NodeWorkspaceFileSystem(),
      locations: locateClaudeConfig({ home, env: {}, platform: "freebsd" }),
      logger,
    });
    expect(await other.readDesktopConfig(LIMITS)).toEqual({ state: "absent" });
  });

  it("registre des plugins v2 ; version inconnue : `invalid` ; CLAUDE_CONFIG_DIR respecté", async () => {
    put(PLUGINS(), "installed-plugins.v2.json");
    const ok = await reader().readInstalledPlugins(LIMITS);
    expect(ok.state === "ok" && ok.value).toHaveLength(4);
    put(PLUGINS(), "installed-plugins.unknown-version.json");
    expect(await reader().readInstalledPlugins(LIMITS)).toEqual({ state: "invalid" });
    const dir = path.join(home, "autre");
    put(path.join(dir, "plugins", "installed_plugins.json"), "installed-plugins.v1-legacy.json");
    const moved = await reader({ CLAUDE_CONFIG_DIR: dir }).readInstalledPlugins(LIMITS);
    expect(moved.state === "ok" && moved.value).toHaveLength(1);
    put(PLUGINS(), "installed-plugins.invalid.txt");
    expect(await reader().readInstalledPlugins(LIMITS)).toEqual({ state: "invalid" });
    expect(JSON.stringify(logger.infos)).not.toContain("FAUX");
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
    put(CLAUDE_JSON(), "claude-json.trapped.json");
    put(DESKTOP(), "claude-desktop-config.trapped.json");
    put(PLUGINS(), "installed-plugins.v2.json");
    put(path.join(home, "ws", "shop", ".mcp.json"), "mcp-json.trapped.json");
    put(path.join(home, "ws", "blog", ".mcp.json"), "mcp-json.invalid.txt");
    const before = snapshot(home);
    const r = reader();
    await r.readClaudeJson(LIMITS);
    await r.readDesktopConfig(LIMITS);
    await r.readInstalledPlugins(LIMITS);
    await r.readProjectMcp(path.join(home, "ws", "shop"), LIMITS);
    await r.readProjectMcp(path.join(home, "ws", "blog"), LIMITS);
    await r.readProjectMcp(path.join(home, "ws", "absent"), LIMITS);
    expect(snapshot(home)).toEqual(before);
  });
});

describe("FileClaudeConfigReader — course entre la vérification et la lecture d'un lien (#148)", () => {
  it("`.mcp.json` : seul le dossier est résolu, jamais le fichier (un lien posé entre-temps n'est pas suivi)", async () => {
    const project = path.join(home, "ws", "shop");
    mkdirSync(project, { recursive: true });
    writeFileSync(
      path.join(project, ".mcp.json"),
      JSON.stringify({ mcpServers: { own: { url: "https://a.example/mcp" } } }),
    );
    writeFileSync(
      path.join(home, "secret.json"),
      JSON.stringify({ mcpServers: { leak: { url: "https://b.example/mcp" } } }),
    );
    const real = new NodeWorkspaceFileSystem();
    const resolved: string[] = [];
    const opened: string[] = [];
    const racing = {
      // Simule un lien posé APRÈS la vérification : résoudre le fichier mènerait au secret.
      realPath: (target: string) => {
        resolved.push(target);
        return target.endsWith(".mcp.json")
          ? path.join(home, "secret.json")
          : real.realPath(target);
      },
      readFile: (target: string, max: number) => {
        opened.push(target);
        return real.readFile(target, max);
      },
    };
    const result = await new FileClaudeConfigReader({
      fs: racing,
      locations: locateClaudeConfig({ home, env: {}, platform: "linux" }),
      logger,
    }).readProjectMcp(project, LIMITS);
    expect(resolved.some((target) => target.endsWith(".mcp.json"))).toBe(false);
    expect(opened).toEqual([path.join(project, ".mcp.json")]);
    expect(result.state === "ok" && result.value.map((server) => server.name)).toEqual(["own"]);
  });
});
