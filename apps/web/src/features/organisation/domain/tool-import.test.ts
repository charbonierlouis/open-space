import { describe, expect, it } from "vitest";
import {
  draftOfImportEntry,
  entryAvailability,
  toolDuplicateKey,
  uniqueToolId,
  type ImportEntry,
} from "./tool-import";
import type { ToolRef } from "./tool";

// Import des PLUGINS installés dans Claude Code (#148, réduit aux plugins par #290) : les connecteurs
// MCP viennent de Claude Code lui-même (`connectors.listed`) et ne s'importent plus.

const plugin = (path: string, id = "outils"): ToolRef => ({
  id,
  kind: "plugin",
  name: id,
  path,
});

const entry = (over: Partial<ImportEntry> & { tool?: ToolRef } = {}): ImportEntry =>
  ({
    entryId: "e1",
    origins: [{ source: "claude_code_plugins" }],
    importable: true,
    tool: plugin("outils/1.0"),
    ...over,
  }) as ImportEntry;

describe("toolDuplicateKey : clé de doublon (#148)", () => {
  it("utilise le chemin d'un plugin, sans tenir compte du nom ni des blancs en bordure", () => {
    expect(toolDuplicateKey(plugin("outils/1.0"))).toBe(
      toolDuplicateKey({ ...plugin(" outils/1.0 "), name: "autre", id: "autre" }),
    );
  });

  it("distingue deux chemins", () => {
    expect(toolDuplicateKey(plugin("a/1"))).not.toBe(toolDuplicateKey(plugin("a/2")));
  });

  it("n'a pas de clé pour le navigateur", () => {
    expect(toolDuplicateKey({ id: "browser", kind: "browser", name: "Navigateur" })).toBeNull();
  });
});

describe("uniqueToolId : identifiant suggéré sans collision (#148)", () => {
  it("garde l'identifiant s'il est libre", () => {
    expect(uniqueToolId("outils", new Set())).toBe("outils");
  });

  it("ajoute un suffixe numérique en cas de collision", () => {
    expect(uniqueToolId("outils", new Set(["outils"]))).toBe("outils-2");
    expect(uniqueToolId("outils", new Set(["outils", "outils-2"]))).toBe("outils-3");
  });

  it("reste dans la longueur maximale d'un identifiant", () => {
    const base = "a".repeat(40);
    const id = uniqueToolId(base, new Set([base]));
    expect(id.length).toBeLessThanOrEqual(40);
    expect(id.endsWith("-2")).toBe(true);
    expect(id).not.toBe(base);
  });

  it("n'attribue jamais l'identifiant réservé au navigateur", () => {
    expect(uniqueToolId("browser", new Set())).toBe("browser-2");
  });
});

describe("draftOfImportEntry : brouillon d'ajout (#148)", () => {
  it("recopie champ par champ la référence, sous l'identifiant choisi", () => {
    expect(draftOfImportEntry(entry(), "mon-id")).toEqual({
      id: "mon-id",
      kind: "plugin",
      name: "outils",
      path: "outils/1.0",
    });
  });

  it("n'emporte jamais un champ inconnu (secret glissé dans la référence)", () => {
    const hostile = entry({
      tool: { ...plugin("outils/1.0"), env: { TOKEN: "x" } } as unknown as ToolRef,
    });
    expect(Object.keys(draftOfImportEntry(hostile, "x")!).sort()).toEqual([
      "id",
      "kind",
      "name",
      "path",
    ]);
  });

  it("refuse une entrée non importable", () => {
    const refused = entry({
      importable: false,
      refusal: "outside_plugins_root",
      kind: "plugin",
      name: "x",
    } as Partial<ImportEntry>);
    expect(draftOfImportEntry(refused, "x")).toBeNull();
  });
});

describe("entryAvailability : une entrée est-elle cochable ? (#148)", () => {
  it("cochable quand elle est importable, valide et absente de l'entreprise", () => {
    expect(entryAvailability(entry(), [])).toEqual({ selectable: true });
  });

  it("non importable : motif du bridge", () => {
    const refused = entry({
      importable: false,
      refusal: "outside_plugins_root",
      kind: "plugin",
      name: "x",
    } as Partial<ImportEntry>);
    expect(entryAvailability(refused, [])).toEqual({
      selectable: false,
      reason: "refused",
      refusal: "outside_plugins_root",
    });
  });

  it("déjà dans l'entreprise (même chemin), sous un autre identifiant", () => {
    expect(entryAvailability(entry(), [plugin("outils/1.0", "autre-nom")])).toEqual({
      selectable: false,
      reason: "already_in_company",
    });
  });

  it("référence refusée par le domaine : invalide", () => {
    const invalidEntry = entry({ tool: plugin("../hors") });
    expect(entryAvailability(invalidEntry, [])).toEqual({ selectable: false, reason: "invalid" });
  });
});
