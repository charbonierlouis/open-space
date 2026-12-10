import { TOOL_CONTROL_CHARACTERS as CONTROL } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { MAX_PLUGIN_VERSION_LENGTH, MAX_TOOL_PATH_LENGTH } from "@open-space/shared/domain";
import { validateToolRef } from "../tool-ref";
import { pluginCandidateOf } from "./candidate";

const INSIDE = { kind: "inside", segments: ["acme-market", "acme-tools", "1.2.0"] } as const;
const install = {
  plugin: "acme-tools@acme-market",
  version: "1.2.0",
  installPath: "/home/alice/.claude/plugins/cache/acme-market/acme-tools/1.2.0",
};

describe("pluginCandidateOf — plugin installé dans Claude Code", () => {
  it("dans le dossier des plugins du bridge : importable, par chemin relatif, jamais installPath", () => {
    const candidate = pluginCandidateOf(install, INSIDE);
    expect(candidate).toMatchObject({
      importable: true,
      ref: { kind: "plugin", name: "acme-tools", path: "acme-market/acme-tools/1.2.0" },
      plugin: "acme-tools@acme-market",
      pluginVersion: "1.2.0",
      secretCount: 0,
      key: "plugin|acme-market/acme-tools/1.2.0",
    });
    expect(JSON.stringify(candidate)).not.toContain("/home/alice");
    if (candidate.importable) {
      expect(validateToolRef({ ...candidate.ref, id: "acme-tools" }).ok).toBe(true);
    }
  });

  it("hors du dossier des plugins : outside_plugins_root, nom et version seulement", () => {
    const candidate = pluginCandidateOf(install, { kind: "outside" });
    expect(candidate).toMatchObject({
      importable: false,
      refusal: "outside_plugins_root",
      kind: "plugin",
      name: "acme-tools",
      plugin: "acme-tools@acme-market",
      pluginVersion: "1.2.0",
    });
    expect(JSON.stringify(candidate)).not.toContain("/home/alice");
    expect(candidate).not.toHaveProperty("ref");
  });

  it("deux installations (portées) du même plugin refusé partagent la clé de fusion", () => {
    const a = pluginCandidateOf(install, { kind: "outside" });
    const b = pluginCandidateOf({ ...install, installPath: "/autre" }, { kind: "outside" });
    expect(a.key).toBe(b.key);
    expect(
      pluginCandidateOf({ ...install, plugin: "x@acme-market" }, { kind: "outside" }).key,
    ).not.toBe(a.key);
  });

  it("sans installPath : invalid_entry", () => {
    expect(pluginCandidateOf({ plugin: "x@y" }, INSIDE)).toMatchObject({
      importable: false,
      refusal: "invalid_entry",
    });
  });

  it.each(["sans-marketplace", "@marketplace", "plugin@", ""])(
    "désignation « %s » qui n'est pas nom@marketplace : invalid_entry",
    (plugin) => {
      expect(pluginCandidateOf({ ...install, plugin }, INSIDE)).toMatchObject({
        importable: false,
        refusal: "invalid_entry",
      });
    },
  );

  it("chemin relatif trop long : too_long", () => {
    const segments = ["a".repeat(MAX_TOOL_PATH_LENGTH + 1)];
    expect(pluginCandidateOf(install, { kind: "inside", segments })).toMatchObject({
      importable: false,
      refusal: "too_long",
    });
  });

  it("segment « .. » ou chemin non relatif : refusé (invalid_entry)", () => {
    expect(pluginCandidateOf(install, { kind: "inside", segments: ["a", ".."] })).toMatchObject({
      importable: false,
      refusal: "invalid_entry",
    });
  });

  it("version neutralisée et coupée ; absente : omise", () => {
    const candidate = pluginCandidateOf(
      { ...install, version: `1\u0007${"0".repeat(200)}` },
      INSIDE,
    );
    expect(candidate.pluginVersion?.length).toBeLessThanOrEqual(MAX_PLUGIN_VERSION_LENGTH);
    expect(candidate.pluginVersion).not.toMatch(CONTROL);
    expect(
      pluginCandidateOf({ plugin: install.plugin, installPath: install.installPath }, INSIDE),
    ).not.toHaveProperty("pluginVersion");
  });
});
