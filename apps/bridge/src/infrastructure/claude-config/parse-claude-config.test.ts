import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseInstalledPlugins } from "./parse-installed-plugins";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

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
