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
