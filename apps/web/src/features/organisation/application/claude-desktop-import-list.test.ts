import { describe, expect, it } from "vitest";
import type { ClaudeDesktopConnectorEntry } from "@open-space/shared/domain";
import type { ClaudeDesktopListing } from "./claude-connectors-bridge";
import { CLAUDE_DESKTOP_IMPORT_TEXT, buildClaudeDesktopGroup } from "./claude-desktop-import-list";
import { EMPTY_IMPORT_SELECTION, toggleEntry } from "./tool-import-list";

const youtube: ClaudeDesktopConnectorEntry = {
  entryId: "yt",
  sourceName: "YouTube",
  secretCount: 2,
  transport: "stdio",
  program: "youtube-mcp.exe",
  importable: true,
  name: "youtube",
};

const ok = (entries: ClaudeDesktopConnectorEntry[], truncated = false): ClaudeDesktopListing => ({
  state: "ok",
  entries,
  truncated,
});

const group = (
  desktop: ClaudeDesktopListing,
  names: string[] = [],
  selection = EMPTY_IMPORT_SELECTION,
) => buildClaudeDesktopGroup({ desktop, connectorNames: names, selection });

describe("groupe « Connecteurs de Claude Desktop » (#359)", () => {
  it("libellé du groupe et mention des connecteurs importés", () => {
    const view = group(ok([youtube]));
    expect(view.label).toBe("Connecteurs de Claude Desktop");
    expect(view.mention).toBe(
      "Les connecteurs importés sont ajoutés à Claude Code et disponibles pour tous vos agents",
    );
  });

  it("une entrée : nom dans Claude Code, nom d'origine s'il diffère, programme, secrets jamais affichés", () => {
    const [entry] = group(ok([youtube])).entries;
    expect(entry).toMatchObject({
      entryId: "yt",
      name: "youtube",
      kindLabel: "Connecteur",
      originalName: "YouTube",
      detail: "youtube-mcp.exe",
      secretsNote: "2 secrets repris de Claude Desktop, jamais affichés",
      checked: false,
      disabled: false,
      disabledReason: null,
    });
  });

  it("le nom d'origine n'est pas répété quand il est identique", () => {
    const [entry] = group(ok([{ ...youtube, sourceName: "youtube" }])).entries;
    expect(entry).not.toHaveProperty("originalName");
  });

  it("l'adresse remplace le programme pour un transport distant", () => {
    const remote: ClaudeDesktopConnectorEntry = {
      entryId: "r",
      sourceName: "slack",
      secretCount: 1,
      transport: "http",
      url: "https://mcp.slack.com/mcp",
      importable: true,
      name: "slack",
    };
    expect(group(ok([remote])).entries[0]).toMatchObject({
      detail: "https://mcp.slack.com/mcp",
      secretsNote: "1 secret repris de Claude Desktop, jamais affiché",
    });
  });

  it.each([
    [0, null],
    [1, "1 secret repris de Claude Desktop, jamais affiché"],
    [98, "98 secrets repris de Claude Desktop, jamais affichés"],
    [99, "99+ secrets repris de Claude Desktop, jamais affichés"],
  ])("%s secret(s) : %s", (secretCount, note) => {
    const [entry] = group(ok([{ ...youtube, secretCount }])).entries;
    expect(entry!.secretsNote ?? null).toBe(note);
  });

  it("une entrée sans nom d'origine différent ni programme n'invente rien", () => {
    const [entry] = group(ok([{ ...youtube, program: undefined, sourceName: "youtube" }])).entries;
    expect(entry!.detail).toBeNull();
  });

  it.each([
    ["already_in_claude_code", "Déjà dans Claude Code"],
    ["duplicate_name", "Nom en double dans Claude Desktop"],
    ["unsupported_transport", "Transport non pris en charge"],
    ["invalid_name", "Nom non utilisable dans Claude Code"],
    ["invalid_command", "Programme non valide"],
    ["invalid_url", "Adresse non valide"],
  ] as const)("entrée refusée %s : désactivée, décochée, motif %s", (refusal, text) => {
    const refused = {
      entryId: "x",
      sourceName: "x",
      secretCount: 0,
      transport: "stdio",
      importable: false,
      refusal,
    } as ClaudeDesktopConnectorEntry;
    const selection = toggleEntry(EMPTY_IMPORT_SELECTION, "x");
    const view = group(ok([refused]), [], selection);
    expect(view.entries[0]).toMatchObject({ disabled: true, disabledReason: text, checked: false });
    expect(view.selectedCount).toBe(0);
  });

  it("un nom déjà listé par Claude Code est marqué « Déjà dans Claude Code » localement", () => {
    const selection = toggleEntry(EMPTY_IMPORT_SELECTION, "yt");
    const view = group(ok([youtube]), ["YOUTUBE"], selection);
    expect(view.entries[0]).toMatchObject({
      disabled: true,
      disabledReason: "Déjà dans Claude Code",
      checked: false,
    });
    expect(view.selectedCount).toBe(0);
  });

  it("cocher une entrée importable : comptée", () => {
    const view = group(ok([youtube]), [], toggleEntry(EMPTY_IMPORT_SELECTION, "yt"));
    expect(view.entries[0]!.checked).toBe(true);
    expect(view.selectedCount).toBe(1);
  });

  it("liste incomplète : l'avertissement ; liste vide : « Aucun connecteur trouvé »", () => {
    expect(group(ok([youtube], true)).truncatedNotice).toBe(
      "La liste est incomplète : certains connecteurs ne sont pas affichés.",
    );
    expect(group(ok([youtube])).truncatedNotice).toBeNull();
    expect(group(ok([])).states).toEqual([
      { text: "Aucun connecteur trouvé dans Claude Desktop", severity: "info" },
    ]);
  });

  it.each([
    ["absent", "Claude Desktop introuvable sur cet ordinateur", "info"],
    ["unreadable", "Configuration de Claude Desktop illisible", "warning"],
    ["invalid", "Configuration de Claude Desktop invalide", "warning"],
    ["too_large", "Configuration de Claude Desktop trop volumineuse", "warning"],
    ["unsupported_platform", "Claude Desktop n'existe pas sur cette plateforme", "info"],
  ] as const)("état de la source %s : dit en clair, sans entrée", (state, text, severity) => {
    const view = group({ state });
    expect(view.states).toEqual([{ text, severity }]);
    expect(view.entries).toEqual([]);
  });

  it("en attente de réponse, ou sans réponse du bridge", () => {
    expect(group({ state: "pending" }).states).toEqual([
      { text: "Recherche des connecteurs de Claude Desktop…", severity: "info" },
    ]);
    expect(group({ state: "no_answer" }).states).toEqual([
      { text: "Les connecteurs de Claude Desktop n'ont pas pu être lus", severity: "warning" },
    ]);
  });

  it("les noms sont du texte non fiable : jamais transformés", () => {
    const [entry] = group(ok([{ ...youtube, sourceName: "<img src=x>" }])).entries;
    expect(entry!.originalName).toBe("<img src=x>");
  });

  it("le texte exporté ne contient aucune donnée secrète", () => {
    expect(JSON.stringify(CLAUDE_DESKTOP_IMPORT_TEXT)).not.toMatch(/valeur|token|password/i);
  });
});
