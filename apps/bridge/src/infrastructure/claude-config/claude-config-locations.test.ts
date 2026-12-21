import path from "node:path";
import { describe, expect, it } from "vitest";
import { locateClaudeConfig } from "./claude-config-locations";

const base = { home: "/home/alice", env: {} as NodeJS.ProcessEnv, platform: "linux" as const };

describe("locateClaudeConfig — registre des plugins de Claude Code", () => {
  it("~/.claude/plugins/installed_plugins.json par défaut", () => {
    expect(locateClaudeConfig(base)).toEqual({
      installedPlugins: path.join("/home/alice", ".claude", "plugins", "installed_plugins.json"),
    });
  });

  it("CLAUDE_CONFIG_DIR remplace le dossier de Claude Code", () => {
    const locations = locateClaudeConfig({ ...base, env: { CLAUDE_CONFIG_DIR: "/data/claude" } });
    expect(locations.installedPlugins).toBe(
      path.join(path.resolve("/data/claude"), "plugins", "installed_plugins.json"),
    );
  });

  it("CLAUDE_CONFIG_DIR vide : ignoré", () => {
    expect(locateClaudeConfig({ ...base, env: { CLAUDE_CONFIG_DIR: "  " } }).installedPlugins).toBe(
      path.join("/home/alice", ".claude", "plugins", "installed_plugins.json"),
    );
  });
});

describe("locateClaudeConfig — Claude Desktop", () => {
  it("win32 : %APPDATA%\\Claude\\claude_desktop_config.json", () => {
    const locations = locateClaudeConfig({
      ...base,
      platform: "win32",
      env: { APPDATA: "C:\\Users\\a\\AppData\\Roaming" },
    });
    expect(locations.desktopConfig).toBe(
      path.join("C:\\Users\\a\\AppData\\Roaming", "Claude", "claude_desktop_config.json"),
    );
  });

  it("win32 sans APPDATA : absent", () => {
    expect(locateClaudeConfig({ ...base, platform: "win32" }).desktopConfig).toBeUndefined();
  });

  it("darwin : ~/Library/Application Support/Claude", () => {
    expect(locateClaudeConfig({ ...base, platform: "darwin" }).desktopConfig).toBe(
      path.join(
        "/home/alice",
        "Library",
        "Application Support",
        "Claude",
        "claude_desktop_config.json",
      ),
    );
  });

  it("linux : absent", () => {
    expect(locateClaudeConfig(base).desktopConfig).toBeUndefined();
  });
});
