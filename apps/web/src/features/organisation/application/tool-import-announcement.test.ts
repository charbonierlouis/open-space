import { describe, expect, it } from "vitest";
import type { DiscoveryReport } from "../domain/tool-import";
import type { ImportOutcome } from "./import-installed-tools";
import { importAnnouncement } from "./tool-import-announcement";
import { EMPTY_IMPORT_SELECTION } from "./tool-import-list";

const entry = (id: string) =>
  ({
    entryId: id,
    origins: [{ source: "claude_code_plugins" }],
    importable: true,
    tool: { id, kind: "plugin", name: id, path: `plugins/${id}` },
  }) as const;

const report = (n: number): DiscoveryReport => ({
  sources: [],
  entries: Array.from({ length: n }, (_, i) => entry(`e${i}`)),
  truncated: false,
});

const outcome: ImportOutcome = {
  added: [{ entryId: "e0", tool: { id: "a", kind: "plugin", name: "A", path: "plugins/a" } }],
  failed: [{ entryId: "e1", name: "B", message: "refusé" }],
};

describe("importAnnouncement : texte de la région vocale permanente (#148, #290)", () => {
  it("rien quand la boîte est fermée ou indisponible (l'alerte porte le message)", () => {
    expect(importAnnouncement({ phase: "idle" })).toBe("");
    expect(importAnnouncement({ phase: "unavailable" })).toBe("");
  });

  it("recherche en cours : parle de plugins", () => {
    expect(importAnnouncement({ phase: "loading" })).toBe(
      "Recherche des plugins installés sur votre ordinateur…",
    );
  });

  it("liste prête : le nombre de plugins, ou l'état vide", () => {
    const ready = (n: number) =>
      importAnnouncement({ phase: "ready", report: report(n), selection: EMPTY_IMPORT_SELECTION });
    expect(ready(0)).toBe("Aucun plugin trouvé dans Claude Code");
    expect(ready(1)).toBe("1 plugin trouvé");
    expect(ready(3)).toBe("3 plugins trouvés");
  });

  it("import en cours, puis terminé (partiel ou non)", () => {
    expect(
      importAnnouncement({
        phase: "importing",
        report: report(1),
        selection: EMPTY_IMPORT_SELECTION,
      }),
    ).toBe("Import en cours…");
    expect(importAnnouncement({ phase: "done", outcome })).toBe(
      "Import partiel : 1 outil ajouté, 1 non ajouté",
    );
    expect(
      importAnnouncement({ phase: "done", outcome: { added: outcome.added, failed: [] } }),
    ).toBe("Import terminé : 1 outil ajouté");
  });
});
