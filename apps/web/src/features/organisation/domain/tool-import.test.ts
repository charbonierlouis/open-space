import { describe, expect, it } from "vitest";
import {
  draftOfImportEntry,
  entryAvailability,
  toolDuplicateKey,
  uniqueToolId,
  type ImportEntry,
} from "./tool-import";
import type { ToolRef } from "./tool";

const http = (url: string, id = "github"): ToolRef => ({
  id,
  kind: "connector",
  name: id,
  transport: "http",
  url,
});

const entry = (over: Partial<ImportEntry> & { tool?: ToolRef } = {}): ImportEntry =>
  ({
    entryId: "e1",
    origins: [{ source: "claude_desktop" }],
    secretCount: 0,
    storableSecretCount: 0,
    importable: true,
    tool: http("https://api.example.com/mcp"),
    ...over,
  }) as ImportEntry;

describe("toolDuplicateKey : clé de doublon (#148)", () => {
  it("normalise l'URL comme new URL(x).href", () => {
    expect(toolDuplicateKey(http("https://API.Example.com"))).toBe(
      toolDuplicateKey(http("https://api.example.com/")),
    );
    expect(toolDuplicateKey(http("https://api.example.com:443/mcp"))).toBe(
      toolDuplicateKey(http("https://api.example.com/mcp")),
    );
  });

  it("ignore le fragment, même vide : https://x/# est https://x/", () => {
    expect(toolDuplicateKey(http("https://x/#"))).toBe(toolDuplicateKey(http("https://x/")));
    expect(toolDuplicateKey(http("https://x/mcp#jeton"))).toBe(
      toolDuplicateKey(http("https://x/mcp")),
    );
  });

  it("un outil existant https://x/# est un doublon de l'entrée https://x/", () => {
    const candidate = entry({ tool: http("https://x/") });
    expect(entryAvailability(candidate, [http("https://x/#", "existant")])).toEqual({
      selectable: false,
      reason: "already_in_company",
    });
  });

  it("distingue deux URL différentes", () => {
    expect(toolDuplicateKey(http("https://a.example.com/mcp"))).not.toBe(
      toolDuplicateKey(http("https://a.example.com/sse")),
    );
  });

  it("utilise la commande d'un connecteur stdio, et le chemin d'un plugin", () => {
    const stdio: ToolRef = {
      id: "fs",
      kind: "connector",
      name: "fs",
      transport: "stdio",
      command: "npx -y serveur",
    };
    const plugin: ToolRef = { id: "p", kind: "plugin", name: "p", path: "outils/1.0" };
    expect(toolDuplicateKey(stdio)).toBe(toolDuplicateKey({ ...stdio, id: "autre" }));
    expect(toolDuplicateKey(plugin)).toBe(toolDuplicateKey({ ...plugin, name: "autre" }));
    expect(toolDuplicateKey(stdio)).not.toBe(toolDuplicateKey(plugin));
  });

  it("ne confond pas une commande, une URL et un chemin de même texte", () => {
    const asUrl = toolDuplicateKey(http("https://a.example.com/"));
    const asCommand = toolDuplicateKey({
      id: "x",
      kind: "connector",
      name: "x",
      transport: "stdio",
      command: "https://a.example.com/",
    });
    expect(asUrl).not.toBe(asCommand);
  });

  it("n'a pas de clé pour le navigateur", () => {
    expect(toolDuplicateKey({ id: "browser", kind: "browser", name: "Navigateur" })).toBeNull();
  });

  it("garde le texte brut d'une URL illisible plutôt que de lever", () => {
    expect(toolDuplicateKey(http("pas une url"))).not.toBeNull();
  });
});

describe("uniqueToolId : identifiant suggéré sans collision (#148)", () => {
  it("garde l'identifiant s'il est libre", () => {
    expect(uniqueToolId("github", new Set())).toBe("github");
  });

  it("ajoute un suffixe numérique en cas de collision", () => {
    expect(uniqueToolId("github", new Set(["github"]))).toBe("github-2");
    expect(uniqueToolId("github", new Set(["github", "github-2"]))).toBe("github-3");
  });

  it("reste dans la longueur maximale d'un identifiant", () => {
    const base = "a".repeat(40);
    const id = uniqueToolId(base, new Set([base]));
    expect(id.length).toBeLessThanOrEqual(40);
    expect(id.endsWith("-2")).toBe(true);
    expect(id).not.toBe(base);
  });

  it("n'attribue jamais l'identifiant réservé au navigateur", () => {
    expect(uniqueToolId("browser", new Set())).toBe("browser-2");
  });
});

describe("draftOfImportEntry : brouillon d'ajout (#148)", () => {
  it("recopie champ par champ la référence, sous l'identifiant choisi", () => {
    expect(draftOfImportEntry(entry(), "mon-id")).toEqual({
      id: "mon-id",
      kind: "connector",
      name: "github",
      transport: "http",
      url: "https://api.example.com/mcp",
    });
  });

  it("n'emporte jamais un champ inconnu (secret glissé dans la référence)", () => {
    const hostile = entry({
      tool: { ...http("https://a.example.com"), env: { TOKEN: "x" } } as unknown as ToolRef,
    });
    expect(Object.keys(draftOfImportEntry(hostile, "x")!).sort()).toEqual([
      "id",
      "kind",
      "name",
      "transport",
      "url",
    ]);
  });

  it("refuse une entrée non importable", () => {
    const refused = entry({
      importable: false,
      refusal: "secret_in_args",
      kind: "connector",
      name: "x",
    } as Partial<ImportEntry>);
    expect(draftOfImportEntry(refused, "x")).toBeNull();
  });
});

describe("entryAvailability : une entrée est-elle cochable ? (#148)", () => {
  it("cochable quand elle est importable, valide et absente de l'entreprise", () => {
    expect(entryAvailability(entry(), [])).toEqual({ selectable: true });
  });

  it("non importable : motif du bridge", () => {
    const refused = entry({
      importable: false,
      refusal: "shell_metacharacter",
      kind: "connector",
      name: "x",
    } as Partial<ImportEntry>);
    expect(entryAvailability(refused, [])).toEqual({
      selectable: false,
      reason: "refused",
      refusal: "shell_metacharacter",
    });
  });

  it("déjà dans l'entreprise (même URL normalisée), sous un autre identifiant", () => {
    expect(entryAvailability(entry(), [http("https://API.example.com/mcp", "autre-nom")])).toEqual({
      selectable: false,
      reason: "already_in_company",
    });
  });

  it("référence refusée par le domaine : invalide", () => {
    const invalidEntry = entry({ tool: http("http://example.com/mcp") });
    expect(entryAvailability(invalidEntry, [])).toEqual({ selectable: false, reason: "invalid" });
  });
});
