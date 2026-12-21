import { describe, expect, it } from "vitest";
import type { ClaudeDesktopConnectorEntry } from "@open-space/shared/domain";
import type { ConnectorImportOutcome } from "./claude-connectors-bridge";
import { ImportClaudeDesktopConnectors } from "./import-claude-desktop-connectors";
import { EMPTY_IMPORT_SELECTION, toggleEntry } from "./tool-import-list";

const entry = (
  name: string,
  over: Partial<ClaudeDesktopConnectorEntry> = {},
): ClaudeDesktopConnectorEntry =>
  ({
    entryId: `e-${name}`,
    sourceName: name,
    secretCount: 1,
    transport: "stdio",
    program: "prog",
    importable: true,
    name,
    ...over,
  }) as ClaudeDesktopConnectorEntry;

const select = (...ids: string[]) =>
  ids.reduce((selection, id) => toggleEntry(selection, id), EMPTY_IMPORT_SELECTION);

/** Faux bridge : enregistre l'ordre des appels et leur chevauchement ; réponses scriptées par entrée. */
function fakeBridge(answers: Record<string, ConnectorImportOutcome> = {}) {
  const calls: string[] = [];
  let running = 0;
  let maxRunning = 0;
  return {
    calls,
    get maxRunning() {
      return maxRunning;
    },
    importFromClaudeDesktop: async (entryId: string): Promise<ConnectorImportOutcome> => {
      calls.push(entryId);
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await Promise.resolve();
      running -= 1;
      return answers[entryId] ?? { ok: true, name: entryId.slice(2) };
    },
  };
}

describe("import des connecteurs de Claude Desktop, un par un (#359)", () => {
  it("n'importe que les entrées cochées, dans l'ordre de la liste, sans chevauchement", async () => {
    const bridge = fakeBridge();
    const rows = await new ImportClaudeDesktopConnectors({ bridge }).execute({
      entries: [entry("a"), entry("b"), entry("c")],
      connectorNames: [],
      selection: select("e-c", "e-a"),
    });
    expect(bridge.calls).toEqual(["e-a", "e-c"]);
    expect(bridge.maxRunning).toBe(1);
    expect(rows).toEqual([
      { entryId: "e-a", name: "a", outcome: { ok: true, name: "a" } },
      { entryId: "e-c", name: "c", outcome: { ok: true, name: "c" } },
    ]);
  });

  it("annonce chaque entrée avant d'attendre l'accord, puis rien à la fin", async () => {
    const waiting: (string | null)[] = [];
    await new ImportClaudeDesktopConnectors({ bridge: fakeBridge() }).execute({
      entries: [entry("a"), entry("b")],
      connectorNames: [],
      selection: select("e-a", "e-b"),
      onWaiting: (name) => waiting.push(name),
    });
    expect(waiting).toEqual(["a", "b", null]);
  });

  it("un refus n'arrête pas les suivantes ; chaque résultat est gardé", async () => {
    const bridge = fakeBridge({ "e-a": { ok: false, reason: "declined" } });
    const rows = await new ImportClaudeDesktopConnectors({ bridge }).execute({
      entries: [entry("a"), entry("b")],
      connectorNames: [],
      selection: select("e-a", "e-b"),
    });
    expect(rows.map((r) => r.outcome)).toEqual([
      { ok: false, reason: "declined" },
      { ok: true, name: "b" },
    ]);
  });

  it("une entrée non importable ou déjà dans Claude Code n'est jamais envoyée, même cochée", async () => {
    const bridge = fakeBridge();
    const rows = await new ImportClaudeDesktopConnectors({ bridge }).execute({
      entries: [
        entry("a"),
        entry("b", { importable: false, refusal: "duplicate_name" } as never),
        entry("c"),
      ],
      connectorNames: ["C"],
      selection: select("e-a", "e-b", "e-c"),
    });
    expect(bridge.calls).toEqual(["e-a"]);
    expect(rows.map((r) => r.entryId)).toEqual(["e-a"]);
  });

  it("une entrée refusée sans nom est nommée par son nom d'origine dans les résultats", async () => {
    const rows = await new ImportClaudeDesktopConnectors({
      bridge: fakeBridge({ "e-a": { ok: false, reason: "unknown_entry" } }),
    }).execute({
      entries: [entry("a", { sourceName: "Origine" })],
      connectorNames: [],
      selection: select("e-a"),
    });
    expect(rows[0]).toMatchObject({ name: "a" });
  });

  it("annulé (fenêtre fermée) : aucune entrée suivante n'est envoyée", async () => {
    const bridge = fakeBridge();
    const controller = new AbortController();
    const rows = await new ImportClaudeDesktopConnectors({ bridge }).execute({
      entries: [entry("a"), entry("b"), entry("c")],
      connectorNames: [],
      selection: select("e-a", "e-b", "e-c"),
      signal: controller.signal,
      onWaiting: (name) => {
        if (name === "a") controller.abort();
      },
    });
    expect(bridge.calls).toEqual(["e-a"]);
    expect(rows.map((r) => r.entryId)).toEqual(["e-a"]);
  });

  it("déjà annulé : rien n'est envoyé", async () => {
    const bridge = fakeBridge();
    await new ImportClaudeDesktopConnectors({ bridge }).execute({
      entries: [entry("a")],
      connectorNames: [],
      selection: select("e-a"),
      signal: AbortSignal.abort(),
    });
    expect(bridge.calls).toEqual([]);
  });

  it("sans sélection : rien n'est envoyé", async () => {
    const bridge = fakeBridge();
    const rows = await new ImportClaudeDesktopConnectors({ bridge }).execute({
      entries: [entry("a")],
      connectorNames: [],
      selection: EMPTY_IMPORT_SELECTION,
    });
    expect(rows).toEqual([]);
    expect(bridge.calls).toEqual([]);
  });
});
