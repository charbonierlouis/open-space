import { describe, expect, it } from "vitest";
import {
  MANAGED_LOCKS,
  pluginIdsToNeutralize,
  userMcpOptions,
  type InstalledPluginRef,
} from "./user-mcp-options";

const installed: InstalledPluginRef[] = [
  { id: "formatter@outils", installPath: "/home/u/.claude/plugins/formatter" },
  { id: "lint@outils", installPath: "/home/u/.claude/plugins/lint" },
  { id: "formatter@outils" },
];

describe("verrous de la politique gérée (#290, D3)", () => {
  it("crochets non gérés bloqués ET règles de permission de l'utilisateur sans effet", () => {
    expect(MANAGED_LOCKS).toEqual({
      allowManagedHooksOnly: true,
      allowManagedPermissionRulesOnly: true,
    });
  });
});

describe("pluginIdsToNeutralize : plugins activés par l'utilisateur, hors ceux reliés à l'agent", () => {
  it("rend chaque identifiant installé une seule fois", () => {
    expect(pluginIdsToNeutralize(installed, [])).toEqual(["formatter@outils", "lint@outils"]);
  });

  it("un plugin relié à l'agent (même dossier) n'est pas neutralisé", () => {
    expect(pluginIdsToNeutralize(installed, ["/home/u/.claude/plugins/lint"])).toEqual([
      "formatter@outils",
    ]);
  });

  it("un plugin relié désigné par son identifiant n'est pas neutralisé", () => {
    expect(pluginIdsToNeutralize(installed, [], ["lint@outils"])).toEqual(["formatter@outils"]);
  });
});

describe("userMcpOptions : mode « user »", () => {
  const options = userMcpOptions("user", ["formatter@outils", "lint@outils"]);

  it("réglages utilisateur lus, configuration MCP non stricte, mode de permission fixé", () => {
    expect(options.settingSources).toEqual(["user"]);
    expect(options).not.toHaveProperty("strictMcpConfig");
    expect(options.permissionMode).toBe("default");
  });

  it("verrous gérés : crochets et règles de permission de l'utilisateur sans effet", () => {
    expect(options.managedSettings).toEqual(MANAGED_LOCKS);
  });

  it("plugins activés par l'utilisateur coupés au niveau des réglages passés par le bridge", () => {
    expect(options.settings).toEqual({
      enabledPlugins: { "formatter@outils": false, "lint@outils": false },
    });
  });

  it("sans plugin à neutraliser : aucun réglage ajouté", () => {
    expect(userMcpOptions("user", [])).not.toHaveProperty("settings");
  });
});

describe("userMcpOptions : mode « isolated » (la politique gérée ne retient pas nos verrous)", () => {
  const options = userMcpOptions("isolated", ["formatter@outils"]);

  it("aucun réglage de fichier, configuration MCP stricte : seuls les connecteurs claude.ai restent", () => {
    expect(options.settingSources).toEqual([]);
    expect(options.strictMcpConfig).toBe(true);
    expect(options.permissionMode).toBe("default");
    expect(options).not.toHaveProperty("settings");
  });

  it("les verrous restent demandés (inoffensifs si la politique les ignore)", () => {
    expect(options.managedSettings).toEqual(MANAGED_LOCKS);
  });
});
