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

describe("importAnnouncement : Claude Desktop (#359)", () => {
  const found = {
    state: "ok",
    truncated: false,
    entries: [
      {
        entryId: "yt",
        sourceName: "YouTube",
        secretCount: 0,
        transport: "stdio",
        importable: true,
        name: "youtube",
      },
    ],
  } as const;

  it("recherche : les connecteurs sont nommés quand Claude Desktop est interrogé", () => {
    expect(importAnnouncement({ phase: "loading", desktop: { state: "pending" } })).toBe(
      "Recherche des plugins et des connecteurs sur votre ordinateur…",
    );
  });

  it("liste prête : plugins puis connecteurs trouvés", () => {
    const base = { phase: "ready", report: report(2), selection: EMPTY_IMPORT_SELECTION } as const;
    expect(importAnnouncement({ ...base, desktop: found })).toBe(
      "2 plugins trouvés, 1 connecteur de Claude Desktop trouvé",
    );
    expect(importAnnouncement({ ...base, desktop: { state: "absent" } })).toBe(
      "2 plugins trouvés. Claude Desktop introuvable sur cet ordinateur",
    );
    expect(importAnnouncement({ ...base, desktop: { state: "invalid" } })).toBe(
      "2 plugins trouvés. Configuration de Claude Desktop invalide",
    );
    expect(
      importAnnouncement({ ...base, desktop: { state: "ok", entries: [], truncated: false } }),
    ).toBe("2 plugins trouvés");
  });

  it("attente de l'accord : le nom du connecteur et l'ordinateur", () => {
    expect(
      importAnnouncement({
        phase: "importing",
        report: report(1),
        selection: EMPTY_IMPORT_SELECTION,
        waiting: "youtube",
      }),
    ).toBe("Confirmez l'ajout de « youtube » sur votre ordinateur");
  });

  it("terminé : le résumé compte aussi les connecteurs", () => {
    expect(
      importAnnouncement({
        phase: "done",
        outcome: { added: [], failed: [] },
        desktop: [{ entryId: "yt", name: "youtube", outcome: { ok: true, name: "youtube" } }],
      }),
    ).toBe("Import terminé : 1 connecteur ajouté");
  });
});
