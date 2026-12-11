import { describe, expect, it } from "vitest";
import type { DiscoveryReport } from "../domain/tool-import";
import type { ImportOutcome } from "./import-installed-tools";
import { importAnnouncement } from "./tool-import-announcement";
import { EMPTY_IMPORT_SELECTION } from "./tool-import-list";

const entry = (id: string) =>
  ({
    entryId: id,
    origins: [{ source: "claude_desktop" }],
    secretCount: 0,
    storableSecretCount: 0,
    importable: true,
    tool: { id, kind: "connector", name: id, transport: "http", url: `https://${id}.example.com` },
  }) as const;

const report = (n: number): DiscoveryReport => ({
  sources: [],
  entries: Array.from({ length: n }, (_, i) => entry(`e${i}`)),
  truncated: false,
});

const outcome: ImportOutcome = {
  added: [{ entryId: "e0", tool: { id: "a", kind: "connector", name: "A" } }],
  failed: [{ entryId: "e1", name: "B", message: "refusé" }],
  secrets: { requested: 0, requestId: null, sent: true },
};

describe("importAnnouncement : texte de la région vocale permanente (#148)", () => {
  it("rien quand la boîte est fermée", () => {
    expect(importAnnouncement({ phase: "idle" })).toBe("");
  });

  it("recherche en cours", () => {
    expect(importAnnouncement({ phase: "loading" })).toBe(
      "Recherche des connecteurs et plugins installés sur votre ordinateur…",
    );
  });

  it("liste prête : le nombre d'entrées, ou l'état vide", () => {
    const ready = (n: number) =>
      importAnnouncement({ phase: "ready", report: report(n), selection: EMPTY_IMPORT_SELECTION });
    expect(ready(1)).toBe("1 connecteur ou plugin trouvé");
    expect(ready(3)).toBe("3 connecteurs et plugins trouvés");
    expect(ready(0)).toBe("Aucun connecteur ni plugin trouvé dans Claude Code ou Claude Desktop");
  });

  it("import en cours", () => {
    expect(
      importAnnouncement({
        phase: "importing",
        report: report(1),
        selection: EMPTY_IMPORT_SELECTION,
      }),
    ).toBe("Import en cours…");
  });

  it("résultat : le résumé, précédé de « Import partiel » s'il y a un refus", () => {
    expect(importAnnouncement({ phase: "done", outcome, reply: null })).toBe(
      "Import partiel : 1 outil ajouté, 1 non ajouté",
    );
    expect(
      importAnnouncement({ phase: "done", outcome: { ...outcome, failed: [] }, reply: null }),
    ).toBe("Import terminé : 1 outil ajouté");
  });

  it("indisponible : l'alerte porte déjà le message, la région reste vide", () => {
    expect(importAnnouncement({ phase: "unavailable" })).toBe("");
  });
});
