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

describe("flux de la boîte d'import avec Claude Desktop (#359)", () => {
  const entry = {
    entryId: "yt",
    sourceName: "YouTube",
    secretCount: 2,
    transport: "stdio",
    program: "youtube-mcp",
    importable: true,
    name: "youtube",
  } as const;
  const found = { state: "ok", entries: [entry], truncated: false } as const;
  const withDesktop = () => startImportFlow({ desktop: true });

  it("sans Claude Desktop (bridge sous v29) : le flux est inchangé", () => {
    expect(startImportFlow()).toEqual({ phase: "loading" });
    expect(ready()).not.toHaveProperty("desktop");
  });

  it("avec Claude Desktop : la recherche est en attente de sa réponse", () => {
    expect(withDesktop()).toEqual({ phase: "loading", desktop: { state: "pending" } });
  });

  it("la découverte arrive avant ou après les plugins : même état prêt", () => {
    const first = applyImportFlow(withDesktop(), {
      type: "claude_desktop_discovered",
      discovery: found,
    });
    expect(first).toMatchObject({ phase: "loading", desktop: found });
    const afterPlugins = applyImportFlow(first, { type: "discovered", report });
    expect(afterPlugins).toMatchObject({ phase: "ready", report, desktop: found });

    const plugins = applyImportFlow(withDesktop(), { type: "discovered", report });
    expect(plugins).toMatchObject({ phase: "ready", desktop: { state: "pending" } });
    expect(
      applyImportFlow(plugins, { type: "claude_desktop_discovered", discovery: found }),
    ).toMatchObject({
      phase: "ready",
      desktop: found,
    });
  });

  it("une découverte reçue sans demande (fermée) ou sans Claude Desktop est ignorée", () => {
    expect(
      applyImportFlow(INITIAL_IMPORT_FLOW, { type: "claude_desktop_discovered", discovery: found }),
    ).toBe(INITIAL_IMPORT_FLOW);
    const plain = ready();
    expect(applyImportFlow(plain, { type: "claude_desktop_discovered", discovery: found })).toBe(
      plain,
    );
  });

  it("une nouvelle découverte repart d'une sélection vide", () => {
    const base = applyImportFlow(applyImportFlow(withDesktop(), { type: "discovered", report }), {
      type: "claude_desktop_discovered",
      discovery: found,
    });
    const checked = applyImportFlow(base, { type: "claude_desktop_toggle", entryId: "yt" });
    expect(checked.phase === "ready" && checked.claudeDesktopSelection?.checked.has("yt")).toBe(
      true,
    );
    const again = applyImportFlow(checked, { type: "claude_desktop_discovered", discovery: found });
    expect(again.phase === "ready" && again.claudeDesktopSelection?.checked.size).toBe(0);
  });

  it("sans réponse de Claude Desktop : « no_answer » seulement s'il attendait encore", () => {
    const waiting = applyImportFlow(withDesktop(), { type: "discovered", report });
    expect(applyImportFlow(waiting, { type: "claude_desktop_timeout" })).toMatchObject({
      desktop: { state: "no_answer" },
    });
    const answered = applyImportFlow(waiting, {
      type: "claude_desktop_discovered",
      discovery: found,
    });
    expect(applyImportFlow(answered, { type: "claude_desktop_timeout" })).toBe(answered);
  });

  it("les noms des connecteurs de Claude Code sont mémorisés", () => {
    const state = applyImportFlow(withDesktop(), { type: "connectors_listed", names: ["slack"] });
    expect(state).toMatchObject({ connectorNames: ["slack"] });
    const next = applyImportFlow(applyImportFlow(state, { type: "discovered", report }), {
      type: "connectors_listed",
      names: ["slack", "youtube"],
    });
    expect(next).toMatchObject({ phase: "ready", connectorNames: ["slack", "youtube"] });
  });

  it("l'entrée est figée pendant l'import ; l'attente de l'accord est suivie par nom", () => {
    const base = applyImportFlow(applyImportFlow(withDesktop(), { type: "discovered", report }), {
      type: "claude_desktop_discovered",
      discovery: found,
    });
    const importing = applyImportFlow(base, { type: "importing" });
    expect(applyImportFlow(importing, { type: "claude_desktop_toggle", entryId: "yt" })).toBe(
      importing,
    );
    const waiting = applyImportFlow(importing, { type: "claude_desktop_waiting", name: "youtube" });
    expect(waiting).toMatchObject({ phase: "importing", waiting: "youtube" });
    const cleared = applyImportFlow(waiting, { type: "claude_desktop_waiting", name: null });
    expect(cleared).not.toHaveProperty("waiting");
  });

  it("un résultat de connecteurs est gardé avec celui des plugins", () => {
    const rows = [
      { entryId: "yt", name: "youtube", outcome: { ok: true, name: "youtube" } },
    ] as const;
    const importing = applyImportFlow(
      applyImportFlow(applyImportFlow(withDesktop(), { type: "discovered", report }), {
        type: "claude_desktop_discovered",
        discovery: found,
      }),
      { type: "importing" },
    );
    expect(applyImportFlow(importing, { type: "imported", outcome, desktop: rows })).toEqual({
      phase: "done",
      outcome,
      desktop: rows,
    });
  });
});
