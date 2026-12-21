import { MAX_COMPANY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { ToolDraft, ToolRef } from "../domain/tool";
import type { DiscoveryReport, ImportEntry } from "../domain/tool-import";
import { ImportInstalledTools, type ToolImportTarget } from "./import-installed-tools";
import { EMPTY_IMPORT_SELECTION, toggleEntry } from "./tool-import-list";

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

const refused = (name: string): ImportEntry =>
  ({
    entryId: `e-${name}`,
    origins: [{ source: "claude_code_plugins" }],
    importable: false,
    refusal: "outside_plugins_root",
    kind: "plugin",
    name,
  }) as ImportEntry;

const report = (entries: ImportEntry[]): DiscoveryReport => ({
  sources: [{ source: "claude_code_plugins", state: "ok" }],
  entries,
  truncated: false,
});

class FakeTarget implements ToolImportTarget {
  readonly added: { draft: ToolDraft; tool: ToolRef }[] = [];
  failing = new Map<string, string>();
  async add(draft: ToolDraft, tool: ToolRef) {
    const message = this.failing.get(tool.id);
    if (message) return { message };
    this.added.push({ draft, tool });
    return null;
  }
}

const select = (...entryIds: string[]) => entryIds.reduce(toggleEntry, EMPTY_IMPORT_SELECTION);

function setup() {
  const target = new FakeTarget();
  return { target, useCase: new ImportInstalledTools({ target }) };
}

describe("ImportInstalledTools : import des plugins (#148, #290)", () => {
  it("n'ajoute rien tant que rien n'est coché", async () => {
    const { target, useCase } = setup();
    const outcome = await useCase.execute({
      report: report([ok(plugin("a"))]),
      existing: [],
      selection: EMPTY_IMPORT_SELECTION,
    });
    expect(target.added).toEqual([]);
    expect(outcome).toEqual({ added: [], failed: [] });
  });

  it("ajoute seulement les entrées cochées, par l'ajout existant, dans l'ordre", async () => {
    const { target, useCase } = setup();
    const outcome = await useCase.execute({
      report: report([ok(plugin("a")), ok(plugin("b")), ok(plugin("c"))]),
      existing: [],
      selection: select("e-c", "e-a"),
    });
    expect(target.added.map((a) => a.tool.id)).toEqual(["a", "c"]);
    expect(outcome.added.map((a) => a.entryId)).toEqual(["e-a", "e-c"]);
    expect(target.added[0]!.draft).toEqual({
      id: "a",
      kind: "plugin",
      name: "a",
      path: "plugins/a",
    });
  });

  it("ne range aucun secret : le résultat n'en porte aucune trace", async () => {
    const { useCase } = setup();
    const outcome = await useCase.execute({
      report: report([ok(plugin("a"))]),
      existing: [],
      selection: select("e-a"),
    });
    expect(outcome).not.toHaveProperty("secrets");
    expect(outcome.added[0]).not.toHaveProperty("keptSecrets");
  });

  it("ignore une entrée non importable même cochée", async () => {
    const { target, useCase } = setup();
    const outcome = await useCase.execute({
      report: report([refused("x")]),
      existing: [],
      selection: select("e-x"),
    });
    expect(target.added).toEqual([]);
    expect(outcome.added).toEqual([]);
  });

  it("n'ajoute pas une seconde fois un doublon de l'entreprise (même chemin)", async () => {
    const { target, useCase } = setup();
    const outcome = await useCase.execute({
      report: report([ok(plugin("a", "plugins/a"))]),
      existing: [plugin("deja", "plugins/a")],
      selection: select("e-a"),
    });
    expect(target.added).toEqual([]);
    expect(outcome.failed).toEqual([
      { entryId: "e-a", name: "a", message: "Déjà dans l'entreprise." },
    ]);
  });

  it("deux entrées de même identifiant : un suffixe départage", async () => {
    const { target, useCase } = setup();
    await useCase.execute({
      report: report([
        ok(plugin("style", "plugins/a"), { entryId: "e1" }),
        ok(plugin("style", "plugins/b"), { entryId: "e2" }),
      ]),
      existing: [],
      selection: select("e1", "e2"),
    });
    expect(new Set(target.added.map((a) => a.tool.id)).size).toBe(2);
  });

  it("un refus de l'ajout n'arrête pas les suivantes ; son message est rapporté", async () => {
    const { target, useCase } = setup();
    target.failing.set("a", "Trop d'outils.");
    const outcome = await useCase.execute({
      report: report([ok(plugin("a")), ok(plugin("b"))]),
      existing: [],
      selection: select("e-a", "e-b"),
    });
    expect(outcome.failed).toEqual([{ entryId: "e-a", name: "a", message: "Trop d'outils." }]);
    expect(outcome.added.map((a) => a.tool.id)).toEqual(["b"]);
  });

  it("respecte le plafond d'outils de l'entreprise", async () => {
    const { target, useCase } = setup();
    const existing = Array.from({ length: MAX_COMPANY_TOOLS }, (_, i) =>
      plugin(`p${i}`, `plugins/p${i}`),
    );
    const outcome = await useCase.execute({
      report: report([ok(plugin("neuf"))]),
      existing,
      selection: select("e-neuf"),
    });
    expect(target.added).toEqual([]);
    expect(outcome.failed).toHaveLength(1);
  });
});
