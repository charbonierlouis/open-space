import { describe, expect, it } from "vitest";
import type { ToolRef } from "../domain/tool";
import type { DiscoveryReport, ImportEntry } from "../domain/tool-import";
import {
  EMPTY_IMPORT_SELECTION,
  IMPORT_TEXT,
  buildImportList,
  clearSelection,
  toggleEntry,
  toggleKeepSecrets,
  type ImportEntryView,
} from "./tool-import-list";

const http = (id: string, url: string): ToolRef => ({
  id,
  kind: "connector",
  name: id,
  transport: "http",
  url,
});
const stdio = (id: string, command: string): ToolRef => ({
  id,
  kind: "connector",
  name: id,
  transport: "stdio",
  command,
});

const ok = (tool: ToolRef, over: Partial<ImportEntry> = {}): ImportEntry =>
  ({
    entryId: `e-${tool.id}`,
    origins: [{ source: "claude_code_user" }],
    secretCount: 0,
    storableSecretCount: 0,
    importable: true,
    tool,
    ...over,
  }) as ImportEntry;

const refused = (name: string, refusal: string, over: Partial<ImportEntry> = {}): ImportEntry =>
  ({
    entryId: `e-${name}`,
    origins: [{ source: "claude_code_user" }],
    secretCount: 0,
    storableSecretCount: 0,
    importable: false,
    refusal,
    kind: "connector",
    name,
    ...over,
  }) as ImportEntry;

const report = (entries: ImportEntry[], over: Partial<DiscoveryReport> = {}): DiscoveryReport => ({
  sources: [
    { source: "claude_code_user", state: "ok" },
    { source: "claude_code_project", state: "ok" },
    { source: "claude_code_plugins", state: "ok" },
    { source: "claude_desktop", state: "ok" },
  ],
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

describe("regroupement par source (#148)", () => {
  it("groupe d'après la première origine, dans l'ordre des sources", () => {
    const view = build(
      report([
        ok(http("a", "https://a.example.com"), { origins: [{ source: "claude_desktop" }] }),
        ok(http("b", "https://b.example.com"), {
          origins: [{ source: "claude_code_project", project: "site" }],
        }),
        ok(http("c", "https://c.example.com")),
        ok(http("d", "https://d.example.com"), {
          origins: [{ source: "claude_desktop" }, { source: "claude_code_user" }],
        }),
      ]),
    );
    expect(view.groups.map((g) => g.source)).toEqual([
      "claude_code_user",
      "claude_code_project",
      "claude_desktop",
    ]);
    expect(view.groups.map((g) => g.entries.map((e) => e.entryId))).toEqual([
      ["e-c"],
      ["e-b"],
      ["e-a", "e-d"],
    ]);
    expect(view.groups.map((g) => g.label)).toEqual([
      "Claude Code · serveurs de l'utilisateur",
      "Claude Code · projets",
      "Claude Desktop",
    ]);
  });

  it("indique le projet d'origine par son nom", () => {
    const view = build(
      report([
        ok(http("b", "https://b.example.com"), {
          origins: [{ source: "claude_code_project", project: "site" }],
        }),
      ]),
    );
    expect(entryOf(view, "e-b").origin).toBe("Claude Code · projet site");
  });

  it("rien n'est coché par défaut", () => {
    const view = build(report([ok(http("a", "https://a.example.com"))]));
    expect(entryOf(view, "e-a").checked).toBe(false);
    expect(view.selectedCount).toBe(0);
    expect(view.canImport).toBe(false);
  });
});

describe("entrées non importables (#148)", () => {
  const refusals: [string, string][] = [
    ["unsupported_transport", "transport"],
    ["headers_helper", "en-têtes"],
    ["secret_in_args", "secret"],
    ["shell_metacharacter", "caractère de shell"],
    ["unsupported_argument", "argument"],
    ["unsupported_program", "programme"],
    ["invalid_url", "URL"],
    ["outside_plugins_root", "dossier des plugins"],
    ["too_long", "trop long"],
    ["invalid_entry", "mal formée"],
  ];

  it.each(refusals)("%s : désactivée avec un motif en clair en français", (refusal, word) => {
    const view = build(report([refused("x", refusal)]));
    const row = entryOf(view, "e-x");
    expect(row.disabled).toBe(true);
    expect(row.disabledReason).toContain(word);
    expect(row.disabledReason).not.toContain(refusal);
  });

  it("couvre tous les motifs du protocole", () => {
    expect(Object.keys(IMPORT_TEXT.refusals).sort()).toEqual(
      [
        "headers_helper",
        "invalid_entry",
        "invalid_url",
        "outside_plugins_root",
        "secret_in_args",
        "shell_metacharacter",
        "too_long",
        "unsupported_argument",
        "unsupported_program",
        "unsupported_transport",
      ].sort(),
    );
  });

  it("ne peut pas être cochée, même si la sélection la contient", () => {
    const selection = { checked: new Set(["e-x"]), keepSecrets: new Set<string>() };
    const view = build(report([refused("x", "secret_in_args")]), [], selection);
    expect(entryOf(view, "e-x").checked).toBe(false);
    expect(view.selectedCount).toBe(0);
  });

  it("une entrée refusée n'affiche ni URL ni commande", () => {
    const view = build(report([refused("x", "secret_in_args", { transport: "stdio" })]));
    expect(entryOf(view, "e-x").detail).toBeNull();
  });
});

describe("doublons (#148)", () => {
  it("« déjà dans l'entreprise » : même URL normalisée, même commande, même chemin", () => {
    const entries = [
      ok(http("a", "https://API.example.com:443/mcp")),
      ok(stdio("b", "npx -y serveur")),
      ok({ id: "p", kind: "plugin", name: "p", path: "outils/1.0" }),
      ok(http("libre", "https://libre.example.com")),
    ];
    const existing: ToolRef[] = [
      http("deja-a", "https://api.example.com/mcp"),
      stdio("deja-b", "npx -y serveur"),
      { id: "deja-p", kind: "plugin", name: "dp", path: "outils/1.0" },
    ];
    const view = build(report(entries), existing);
    for (const id of ["e-a", "e-b", "e-p"]) {
      const row = entryOf(view, id);
      expect(row.notes).toContain("déjà dans l'entreprise");
      expect(row.disabled).toBe(true);
      expect(row.disabledReason).toBe("déjà dans l'entreprise");
    }
    expect(entryOf(view, "e-libre").disabled).toBe(false);
    expect(entryOf(view, "e-libre").notes).toEqual([]);
  });

  it("« aussi dans <source> » vient des autres origines", () => {
    const view = build(
      report([
        ok(http("a", "https://a.example.com"), {
          origins: [
            { source: "claude_code_user" },
            { source: "claude_desktop" },
            { source: "claude_code_project", project: "site" },
          ],
        }),
      ]),
    );
    expect(entryOf(view, "e-a").notes).toEqual([
      "aussi dans Claude Desktop, Claude Code · projet site",
    ]);
    expect(entryOf(view, "e-a").disabled).toBe(false);
  });

  it("une entrée à une seule origine n'a pas de mention « aussi dans »", () => {
    const view = build(report([ok(http("a", "https://a.example.com"))]));
    expect(entryOf(view, "e-a").notes).toEqual([]);
  });
});

describe("sélection (#148)", () => {
  const view0 = () => report([ok(http("a", "https://a.example.com"))]);

  it("cocher puis décocher une entrée", () => {
    const checked = toggleEntry(EMPTY_IMPORT_SELECTION, "e-a");
    expect(build(view0(), [], checked).selectedCount).toBe(1);
    expect(build(view0(), [], checked).canImport).toBe(true);
    const unchecked = toggleEntry(checked, "e-a");
    expect(build(view0(), [], unchecked).selectedCount).toBe(0);
  });

  it("ne modifie pas la sélection reçue", () => {
    const before = EMPTY_IMPORT_SELECTION;
    toggleEntry(before, "e-a");
    expect(before.checked.size).toBe(0);
  });

  it("décocher une entrée retire aussi son choix de garder les secrets", () => {
    let selection = toggleEntry(EMPTY_IMPORT_SELECTION, "e-a");
    selection = toggleKeepSecrets(selection, "e-a");
    expect(selection.keepSecrets.has("e-a")).toBe(true);
    selection = toggleEntry(selection, "e-a");
    expect(selection.keepSecrets.has("e-a")).toBe(false);
  });

  it("compte seulement les entrées cochées et disponibles", () => {
    const selection = {
      checked: new Set(["e-a", "e-dup", "e-inconnue"]),
      keepSecrets: new Set<string>(),
    };
    const r = report([
      ok(http("a", "https://a.example.com")),
      ok(http("dup", "https://dup.example.com")),
    ]);
    const view = build(r, [http("deja", "https://dup.example.com")], selection);
    expect(view.selectedCount).toBe(1);
  });

  it("clearSelection vide tout", () => {
    const selection = toggleKeepSecrets(toggleEntry(EMPTY_IMPORT_SELECTION, "e-a"), "e-a");
    expect(clearSelection().checked.size).toBe(0);
    expect(clearSelection().keepSecrets.size).toBe(0);
    expect(selection.checked.size).toBe(1);
  });
});

describe("secrets (#148)", () => {
  const withSecrets = (n: number, storable = n) =>
    report([
      ok(http("a", "https://a.example.com"), { secretCount: n, storableSecretCount: storable }),
    ]);

  it("annonce le nombre de secrets détectés, qui restent sur l'ordinateur", () => {
    expect(entryOf(build(withSecrets(2)), "e-a").secrets?.text).toBe(
      "2 secrets détectés, ils restent sur votre ordinateur",
    );
    expect(entryOf(build(withSecrets(1)), "e-a").secrets?.text).toBe(
      "1 secret détecté, il reste sur votre ordinateur",
    );
  });

  it("n'affiche rien sans secret", () => {
    expect(entryOf(build(withSecrets(0)), "e-a").secrets).toBeNull();
  });

  it("propose « Les garder dans le coffre local », décochée par défaut, une fois l'entrée cochée", () => {
    const before = entryOf(build(withSecrets(1)), "e-a").secrets!;
    expect(before.keep).toBe(false);
    expect(before.canKeep).toBe(false);
    expect(IMPORT_TEXT.keepSecrets).toBe("Les garder dans le coffre local");

    const checked = toggleEntry(EMPTY_IMPORT_SELECTION, "e-a");
    const afterCheck = entryOf(build(withSecrets(1), [], checked), "e-a").secrets!;
    expect(afterCheck.canKeep).toBe(true);
    expect(afterCheck.keep).toBe(false);

    const kept = toggleKeepSecrets(checked, "e-a");
    expect(entryOf(build(withSecrets(1), [], kept), "e-a").secrets!.keep).toBe(true);
  });

  it("sans secret rangeable : pas de case, et une explication à part", () => {
    const secrets = entryOf(build(withSecrets(2, 0)), "e-a").secrets!;
    expect(secrets.offerKeep).toBe(false);
    expect(secrets.canKeep).toBe(false);
    expect(secrets.text).toBe("2 secrets détectés, ils restent sur votre ordinateur");
    expect(secrets.otherText).toBe(
      "2 secrets non rangeables (retirés de l'URL ou références à des variables) : à saisir lors de la liaison",
    );
  });

  it("sans secret rangeable, même cochée, l'entrée n'offre jamais la case", () => {
    const checked = toggleEntry(EMPTY_IMPORT_SELECTION, "e-a");
    const secrets = entryOf(build(withSecrets(1, 0), [], checked), "e-a").secrets!;
    expect(secrets.offerKeep).toBe(false);
    expect(secrets.canKeep).toBe(false);
    expect(secrets.keep).toBe(false);
    expect(secrets.otherText).toBe(
      "1 secret non rangeable (retiré de l'URL ou référence à une variable) : à saisir lors de la liaison",
    );
  });

  it("secrets rangeables et autres : case offerte et explication des autres", () => {
    const secrets = entryOf(build(withSecrets(3, 1)), "e-a").secrets!;
    expect(secrets.offerKeep).toBe(true);
    expect(secrets.otherText).toBe(
      "2 secrets non rangeables (retirés de l'URL ou références à des variables) : à saisir lors de la liaison",
    );
  });

  it("tous rangeables : pas d'explication à part", () => {
    const secrets = entryOf(build(withSecrets(2, 2)), "e-a").secrets!;
    expect(secrets.offerKeep).toBe(true);
    expect(secrets.otherText).toBeNull();
  });

  it("ne rend jamais cochable le rangement d'une entrée non cochée", () => {
    const selection = toggleKeepSecrets(EMPTY_IMPORT_SELECTION, "e-a");
    expect(selection.keepSecrets.has("e-a")).toBe(false);
  });
});

describe("avertissements (#148)", () => {
  it("un plugin porte l'avertissement de confiance", () => {
    const plugin = ok(
      { id: "p", kind: "plugin", name: "p", path: "p/1" },
      { plugin: "p@marche", pluginVersion: "1.0.0", origins: [{ source: "claude_code_plugins" }] },
    );
    const row = entryOf(build(report([plugin])), plugin.entryId);
    expect(row.warnings).toContain(
      "Un plugin peut exécuter du code : n'importez que des sources de confiance",
    );
    expect(row.detail).toBe("p@marche · version 1.0.0");
  });

  it("un plugin refusé porte aussi l'avertissement, et son nom@marché", () => {
    const row = entryOf(
      build(
        report([
          refused("p", "outside_plugins_root", {
            kind: "plugin",
            plugin: "p@marche",
            pluginVersion: "2.0",
            origins: [{ source: "claude_code_plugins" }],
          } as Partial<ImportEntry>),
        ]),
      ),
      "e-p",
    );
    expect(row.warnings).toHaveLength(1);
    expect(row.detail).toBe("p@marche · version 2.0");
  });

  it("une entrée stdio porte l'avertissement d'exécution locale, montre sa commande", () => {
    const row = entryOf(build(report([ok(stdio("fs", "npx -y serveur"))])), "e-fs");
    expect(row.warnings).toEqual(["La commande s'exécutera sur votre ordinateur"]);
    expect(row.detail).toBe("npx -y serveur");
  });

  it("un connecteur distant n'a pas d'avertissement et montre son URL", () => {
    const row = entryOf(build(report([ok(http("a", "https://a.example.com/mcp"))])), "e-a");
    expect(row.warnings).toEqual([]);
    expect(row.detail).toBe("https://a.example.com/mcp");
  });

  it("une entrée refusée en stdio porte l'avertissement sans montrer de commande", () => {
    const row = entryOf(
      build(report([refused("x", "secret_in_args", { transport: "stdio" })])),
      "e-x",
    );
    expect(row.warnings).toEqual(["La commande s'exécutera sur votre ordinateur"]);
  });
});

describe("états des sources, état vide, mentions (#148)", () => {
  const states: [string, string][] = [
    ["absent", "fichier introuvable"],
    ["unreadable", "illisible"],
    ["invalid", "format invalide"],
    ["too_large", "trop volumineux"],
  ];

  it.each(states)("source %s : « %s », sans masquer les autres", (state, text) => {
    const r = report([ok(http("a", "https://a.example.com"))], {
      sources: [
        { source: "claude_code_user", state: "ok" },
        { source: "claude_desktop", state: state as "absent" },
      ],
    });
    const view = build(r);
    const desktop = view.groups.find((g) => g.source === "claude_desktop")!;
    expect(desktop.states).toEqual([
      { scope: null, text, severity: state === "absent" ? "info" : "warning" },
    ]);
    expect(desktop.entries).toEqual([]);
    expect(view.groups.find((g) => g.source === "claude_code_user")!.entries).toHaveLength(1);
  });

  it("un .mcp.json de projet en échec est rattaché à son projet par son nom", () => {
    const view = build(
      report([], {
        sources: [
          { source: "claude_code_project", state: "ok" },
          { source: "claude_code_project", state: "invalid", project: "site" },
        ],
      }),
    );
    const group = view.groups.find((g) => g.source === "claude_code_project")!;
    expect(group.states).toEqual([
      { scope: "projet site", text: "format invalide", severity: "warning" },
    ]);
  });

  it("une source lue sans entrée ne s'affiche pas", () => {
    expect(build(report([])).groups).toEqual([]);
  });

  it("état vide quand aucune entrée n'est trouvée", () => {
    const view = build(report([]));
    expect(view.emptyText).toBe(
      "Aucun connecteur ni plugin trouvé dans Claude Code ou Claude Desktop",
    );
  });

  it("pas d'état vide quand des entrées existent", () => {
    expect(build(report([ok(http("a", "https://a.example.com"))])).emptyText).toBeNull();
  });

  it("mention fixe sur les connecteurs de claude.ai", () => {
    expect(build(report([])).claudeAiNotice).toBe(
      "Les connecteurs ajoutés sur claude.ai ne peuvent pas être importés : reliez-les une fois dans Open Space.",
    );
  });

  it("affiche truncated", () => {
    expect(build(report([], { truncated: true })).truncatedNotice).toBe(
      "La liste est incomplète : certaines entrées ne sont pas affichées.",
    );
    expect(build(report([])).truncatedNotice).toBeNull();
  });
});
