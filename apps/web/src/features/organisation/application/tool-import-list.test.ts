import { describe, expect, it } from "vitest";
import type { ToolRef } from "../domain/tool";
import type { DiscoveryReport, ImportEntry } from "../domain/tool-import";
import {
  EMPTY_IMPORT_SELECTION,
  IMPORT_TEXT,
  buildImportList,
  clearSelection,
  toggleEntry,
  type ImportEntryView,
} from "./tool-import-list";

const plugin = (id: string, path = `plugins/${id}`): ToolRef => ({
  id,
  kind: "plugin",
  name: id,
  path,
});

const ok = (tool: ToolRef, over: Partial<ImportEntry> = {}): ImportEntry =>
  ({
    entryId: `e-${tool.id}`,
    origins: [{ source: "claude_code_plugins" }],
    importable: true,
    tool,
    ...over,
  }) as ImportEntry;

const refused = (name: string, refusal: string, over: Partial<ImportEntry> = {}): ImportEntry =>
  ({
    entryId: `e-${name}`,
    origins: [{ source: "claude_code_plugins" }],
    importable: false,
    refusal,
    kind: "plugin",
    name,
    ...over,
  }) as ImportEntry;

const report = (entries: ImportEntry[], over: Partial<DiscoveryReport> = {}): DiscoveryReport => ({
  sources: [{ source: "claude_code_plugins", state: "ok" }],
  entries,
  truncated: false,
  ...over,
});

const build = (r: DiscoveryReport, existing: ToolRef[] = [], selection = EMPTY_IMPORT_SELECTION) =>
  buildImportList({ report: r, existing, selection });

const entryOf = (view: ReturnType<typeof build>, entryId: string): ImportEntryView => {
  for (const group of view.groups) {
    const found = group.entries.find((e) => e.entryId === entryId);
    if (found) return found;
  }
  throw new Error(`entrée ${entryId} introuvable`);
};

describe("liste d'import des plugins (#148, #290)", () => {
  it("une seule source : les plugins installés de Claude Code", () => {
    const view = build(report([ok(plugin("style"))]));
    expect(view.groups.map((g) => [g.source, g.label])).toEqual([
      ["claude_code_plugins", "Plugins de Claude Code"],
    ]);
    expect(view.groups[0]!.entries.map((e) => e.name)).toEqual(["style"]);
  });

  it("libellés de la boîte : Claude Code et Claude Desktop", () => {
    expect(IMPORT_TEXT.button).toBe("Importer depuis Claude");
    expect(IMPORT_TEXT.title).toBe("Importer depuis Claude");
    expect(IMPORT_TEXT.subtitle).toBe("Plugins de Claude Code et connecteurs de Claude Desktop");
    expect(IMPORT_TEXT.empty).toBe("Aucun plugin trouvé dans Claude Code");
  });

  it("une entrée : nom, type « Plugin », plugin@marketplace et version, origine, avertissement", () => {
    const entry = ok(plugin("style"), { plugin: "style@market", pluginVersion: "1.2.0" });
    const view = entryOf(build(report([entry])), "e-style");
    expect(view).toMatchObject({
      name: "style",
      kindLabel: "Plugin",
      detail: "style@market · version 1.2.0",
      origin: "Plugins de Claude Code",
      checked: false,
      disabled: false,
      disabledReason: null,
      warnings: [IMPORT_TEXT.pluginWarning],
    });
  });

  it("sans nom de plugin, le chemin relatif est montré", () => {
    expect(entryOf(build(report([ok(plugin("style"))])), "e-style").detail).toBe("plugins/style");
  });

  it("n'a plus de secrets : aucune mention ni case « coffre local »", () => {
    const view = entryOf(build(report([ok(plugin("style"))])), "e-style");
    expect(view).not.toHaveProperty("secrets");
    expect(IMPORT_TEXT).not.toHaveProperty("keepSecrets");
  });

  it.each([
    ["outside_plugins_root", "Plugin installé hors du dossier des plugins d'Open Space"],
    ["too_long", "Chemin trop long"],
    ["invalid_entry", "Déclaration incomplète ou mal formée"],
  ] as const)("refus %s : désactivée avec son motif en clair", (refusal, text) => {
    const view = entryOf(build(report([refused("rogue", refusal)])), "e-rogue");
    expect(view).toMatchObject({ disabled: true, disabledReason: text, checked: false });
    expect(view.detail).toBeNull();
  });

  it("une entrée refusée ne peut pas être cochée, même si la sélection la contient", () => {
    const selection = toggleEntry(EMPTY_IMPORT_SELECTION, "e-rogue");
    const view = build(report([refused("rogue", "too_long")]), [], selection);
    expect(entryOf(view, "e-rogue").checked).toBe(false);
    expect(view.selectedCount).toBe(0);
    expect(view.canImport).toBe(false);
  });

  it("« déjà dans l'entreprise » : même chemin, quel que soit l'identifiant", () => {
    const view = build(report([ok(plugin("style"))]), [plugin("autre", "plugins/style")]);
    expect(entryOf(view, "e-style")).toMatchObject({
      disabled: true,
      disabledReason: "déjà dans l'entreprise",
      notes: ["déjà dans l'entreprise"],
    });
  });

  it("rien n'est coché par défaut ; cocher puis décocher", () => {
    const entries = [ok(plugin("a")), ok(plugin("b"))];
    expect(build(report(entries)).selectedCount).toBe(0);
    const checked = toggleEntry(EMPTY_IMPORT_SELECTION, "e-a");
    const view = build(report(entries), [], checked);
    expect(entryOf(view, "e-a").checked).toBe(true);
    expect(entryOf(view, "e-b").checked).toBe(false);
    expect(view).toMatchObject({ selectedCount: 1, canImport: true });
    expect(toggleEntry(checked, "e-a").checked.size).toBe(0);
    expect(clearSelection()).toBe(EMPTY_IMPORT_SELECTION);
  });

  it("liste vide : le texte dédié ; liste incomplète : l'avertissement", () => {
    expect(build(report([])).emptyText).toBe("Aucun plugin trouvé dans Claude Code");
    expect(build(report([ok(plugin("a"))])).emptyText).toBeNull();
    expect(build(report([ok(plugin("a"))], { truncated: true })).truncatedNotice).toBe(
      IMPORT_TEXT.truncated,
    );
  });

  it("le registre des plugins illisible ou absent : l'état est dit, sans entrée", () => {
    const view = build(
      report([], { sources: [{ source: "claude_code_plugins", state: "absent" }] }),
    );
    expect(view.groups).toEqual([
      {
        source: "claude_code_plugins",
        label: "Plugins de Claude Code",
        states: [{ scope: null, text: "fichier introuvable", severity: "info" }],
        entries: [],
      },
    ]);
    const broken = build(
      report([], { sources: [{ source: "claude_code_plugins", state: "invalid" }] }),
    );
    expect(broken.groups[0]!.states[0]).toMatchObject({
      text: "format invalide",
      severity: "warning",
    });
  });

  it("rappelle que les connecteurs claude.ai ne s'importent pas : ils sont dans Claude Code", () => {
    expect(build(report([])).claudeAiNotice).toBe(IMPORT_TEXT.connectorsNotice);
    expect(IMPORT_TEXT.connectorsNotice).toBe(
      "Les connecteurs déjà présents dans Claude Code ne s'importent pas : ils sont lus directement (section « Connecteurs »).",
    );
  });

  it("le nom d'un plugin est du texte non fiable, jamais interprété", () => {
    const view = entryOf(build(report([refused("<img src=x>", "invalid_entry")])), "e-<img src=x>");
    expect(view.name).toBe("<img src=x>");
  });
});

describe("liste d'import avec le groupe Claude Desktop (#359)", () => {
  const youtube = {
    entryId: "yt",
    sourceName: "YouTube",
    secretCount: 2,
    transport: "stdio",
    program: "youtube-mcp",
    importable: true,
    name: "youtube",
  } as const;
  const desktop = { state: "ok", entries: [youtube], truncated: false } as const;

  it("sans Claude Desktop : pas de groupe, et un sous-titre qui ne le mentionne pas", () => {
    const view = build(report([ok(plugin("a"))]));
    expect(view.desktop).toBeNull();
    expect(view.subtitle).toBe("Plugins de Claude Code");
    expect(view.subtitle).not.toContain("Claude Desktop");
  });

  it("avec Claude Desktop : le sous-titre cite les deux sources", () => {
    const view = buildImportList({
      report: report([]),
      existing: [],
      selection: EMPTY_IMPORT_SELECTION,
      desktop: { state: "absent" },
    });
    expect(view.subtitle).toBe("Plugins de Claude Code et connecteurs de Claude Desktop");
  });

  it("avec Claude Desktop : le groupe est construit et ses cases comptent dans la sélection", () => {
    const view = buildImportList({
      report: report([ok(plugin("a"))]),
      existing: [],
      selection: toggleEntry(EMPTY_IMPORT_SELECTION, "e-a"),
      desktop,
      claudeDesktopSelection: toggleEntry(EMPTY_IMPORT_SELECTION, "yt"),
      connectorNames: [],
    });
    expect(view.desktop?.label).toBe("Connecteurs de Claude Desktop");
    expect(view.selectedCount).toBe(2);
    expect(view.canImport).toBe(true);
  });

  it("seul un connecteur coché suffit à importer ; les plugins restent listés", () => {
    const view = buildImportList({
      report: report([ok(plugin("a"))]),
      existing: [],
      selection: EMPTY_IMPORT_SELECTION,
      desktop,
      claudeDesktopSelection: toggleEntry(EMPTY_IMPORT_SELECTION, "yt"),
      connectorNames: [],
    });
    expect(view.canImport).toBe(true);
    expect(view.groups[0]!.entries).toHaveLength(1);
  });

  it("une source Claude Desktop absente n'empêche pas les plugins", () => {
    const view = buildImportList({
      report: report([ok(plugin("a"))]),
      existing: [],
      selection: toggleEntry(EMPTY_IMPORT_SELECTION, "e-a"),
      desktop: { state: "absent" },
    });
    expect(view.desktop?.states).toEqual([
      { text: "Claude Desktop introuvable sur cet ordinateur", severity: "info" },
    ]);
    expect(view.canImport).toBe(true);
  });
});
