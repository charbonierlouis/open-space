import { describe, expect, it } from "vitest";
import type { DiscoveryReport } from "../domain/tool-import";
import type { ImportOutcome } from "./import-installed-tools";
import {
  INITIAL_IMPORT_FLOW,
  applyImportFlow,
  startImportFlow,
  type ImportFlowState,
} from "./tool-import-flow";

const tool = { id: "a", kind: "plugin", name: "A", path: "plugins/a" } as const;

const report: DiscoveryReport = {
  sources: [{ source: "claude_code_plugins", state: "ok" }],
  entries: [
    { entryId: "e1", origins: [{ source: "claude_code_plugins" }], importable: true, tool },
  ],
  truncated: false,
};

const outcome: ImportOutcome = { added: [{ entryId: "e1", tool }], failed: [] };

const ready = (): ImportFlowState =>
  applyImportFlow(startImportFlow(), { type: "discovered", report });

describe("flux de la boîte d'import des plugins (#148, #290)", () => {
  it("part de « fermée » ; demander la liste passe en chargement", () => {
    expect(INITIAL_IMPORT_FLOW).toEqual({ phase: "idle" });
    expect(startImportFlow()).toEqual({ phase: "loading" });
  });

  it("la liste reçue pendant le chargement : prête, sélection vide", () => {
    expect(ready()).toMatchObject({ phase: "ready", report });
    expect(ready()).toMatchObject({ selection: { checked: new Set() } });
  });

  it("une liste inattendue (fermée) est ignorée", () => {
    expect(applyImportFlow(INITIAL_IMPORT_FLOW, { type: "discovered", report })).toBe(
      INITIAL_IMPORT_FLOW,
    );
  });

  it("cocher puis décocher une entrée", () => {
    const checked = applyImportFlow(ready(), { type: "toggle", entryId: "e1" });
    expect(checked.phase === "ready" && checked.selection.checked.has("e1")).toBe(true);
    const unchecked = applyImportFlow(checked, { type: "toggle", entryId: "e1" });
    expect(unchecked.phase === "ready" && unchecked.selection.checked.size).toBe(0);
  });

  it("import : en cours (cases figées), puis terminé avec son résultat", () => {
    const importing = applyImportFlow(ready(), { type: "importing" });
    expect(importing.phase).toBe("importing");
    expect(applyImportFlow(importing, { type: "toggle", entryId: "e1" })).toBe(importing);
    expect(applyImportFlow(importing, { type: "imported", outcome })).toEqual({
      phase: "done",
      outcome,
    });
  });

  it("indisponible : pendant le chargement ou la liste ; l'import en cours n'est pas touché", () => {
    expect(applyImportFlow(startImportFlow(), { type: "unavailable" })).toEqual({
      phase: "unavailable",
    });
    expect(applyImportFlow(ready(), { type: "unavailable" })).toEqual({ phase: "unavailable" });
    const importing = applyImportFlow(ready(), { type: "importing" });
    expect(applyImportFlow(importing, { type: "unavailable" })).toBe(importing);
  });

  it("lien perdu : la liste n'est plus fiable ; un résultat déjà obtenu reste", () => {
    expect(applyImportFlow(ready(), { type: "unlinked" })).toEqual({ phase: "unavailable" });
    const done = applyImportFlow(applyImportFlow(ready(), { type: "importing" }), {
      type: "imported",
      outcome,
    });
    expect(applyImportFlow(done, { type: "unlinked" })).toBe(done);
  });
});
