import { describe, expect, it } from "vitest";
import { locateClaudeConfig } from "./claude-config-locations";

const base = { home: "/home/alice", env: {} as NodeJS.ProcessEnv, platform: "linux" as const };

describe("locateClaudeConfig — emplacements des configurations de Claude", () => {
  it("Claude Code : ~/.claude.json et ~/.claude/plugins/installed_plugins.json", () => {
    expect(locateClaudeConfig(base)).toMatchObject({
      claudeJson: "/home/alice/.claude.json",
      installedPlugins: "/home/alice/.claude/plugins/installed_plugins.json",
    });
  });

  it("CLAUDE_CONFIG_DIR remplace le dossier de Claude Code", () => {
    const locations = locateClaudeConfig({ ...base, env: { CLAUDE_CONFIG_DIR: "/data/claude" } });
    expect(locations.claudeJson).toBe("/data/claude/.claude.json");
    expect(locations.installedPlugins).toBe("/data/claude/plugins/installed_plugins.json");
  });

  it("CLAUDE_CONFIG_DIR vide : ignoré", () => {
    expect(locateClaudeConfig({ ...base, env: { CLAUDE_CONFIG_DIR: "  " } }).claudeJson).toBe(
      "/home/alice/.claude.json",
    );
  });

  it.each([
    ["linux", "/home/alice/.config/Claude/claude_desktop_config.json"],
    ["darwin", "/home/alice/Library/Application Support/Claude/claude_desktop_config.json"],
  ] as const)("Claude Desktop sous %s", (platform, expected) => {
    expect(locateClaudeConfig({ ...base, platform }).desktopConfig).toBe(expected);
  });

  it("Claude Desktop sous Windows : %APPDATA%\\Claude ; sans APPDATA, introuvable", () => {
    const env = { APPDATA: "C:\\Users\\alice\\AppData\\Roaming" };
    expect(locateClaudeConfig({ ...base, platform: "win32", env }).desktopConfig).toBe(
      "C:\\Users\\alice\\AppData\\Roaming\\Claude\\claude_desktop_config.json",
    );
    expect(locateClaudeConfig({ ...base, platform: "win32" }).desktopConfig).toBeUndefined();
  });

  it("autre système : pas de Claude Desktop", () => {
    expect(locateClaudeConfig({ ...base, platform: "freebsd" }).desktopConfig).toBeUndefined();
  });
});
