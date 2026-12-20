import { MAX_DISCOVERED_TOOLS, MAX_DISCOVERY_SOURCE_REPORTS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseBridgeEvent } from "./parse-bridge-event";

type Json = Record<string, unknown>;

const parse = (value: unknown) => parseBridgeEvent(JSON.stringify(value));

// Depuis #290 (v27), la découverte ne rend plus que les PLUGINS installés dans Claude Code : les
// connecteurs viennent de `connectors.listed`. Une entrée de connecteur, un secret, une source de
// configuration MCP ne passent plus.

const plugin = (over: Json = {}): Json => ({
  entryId: "aB3_-xYz0123456789ABCD",
  origins: [{ source: "claude_code_plugins" }],
  importable: true,
  plugin: "outils@marche",
  pluginVersion: "1.2.3",
  tool: { id: "outils", kind: "plugin", name: "outils", path: "outils/1.2.3" },
  ...over,
});

const refused = (over: Json = {}): Json => ({
  entryId: "refused-1",
  origins: [{ source: "claude_code_plugins" }],
  importable: false,
  refusal: "outside_plugins_root",
  kind: "plugin",
  name: "Hors dossier",
  ...over,
});

const discovered = (over: Json = {}): Json => ({
  type: "tools.discovered",
  sources: [{ source: "claude_code_plugins", state: "ok" }],
  entries: [plugin()],
  truncated: false,
  ...over,
});

const dropped = (value: unknown) => {
  const message = parse(value) as { entries: unknown[]; truncated: boolean } | null;
  if (message === null) return "message rejeté en entier";
  return message.entries.length === 0 && message.truncated ? null : message;
};

describe("tools.discovered : plugins seulement (#290)", () => {
  it("accepte une réponse complète : un plugin importable et un plugin refusé", () => {
    const message = discovered({ entries: [plugin(), refused()], truncated: true });
    expect(parse(message)).toEqual(message);
  });

  it("accepte une réponse vide", () => {
    expect(parse(discovered({ entries: [] }))).toMatchObject({ type: "tools.discovered" });
  });

  it("n'accepte plus aucune source de configuration MCP (utilisateur, projet, Claude Desktop)", () => {
    for (const source of ["claude_code_user", "claude_code_project", "claude_desktop"]) {
      expect(parse(discovered({ sources: [{ source, state: "ok" }] }))).toBeNull();
      expect(dropped(discovered({ entries: [plugin({ origins: [{ source }] })] }))).toBeNull();
    }
  });

  it("n'accepte plus de projet sur une source ni sur une origine", () => {
    expect(
      parse(
        discovered({ sources: [{ source: "claude_code_plugins", state: "ok", project: "p" }] }),
      ),
    ).toBeNull();
    expect(
      dropped(
        discovered({
          entries: [plugin({ origins: [{ source: "claude_code_plugins", project: "p" }] })],
        }),
      ),
    ).toBeNull();
  });

  it("écarte une entrée de connecteur (la forme n'existe plus), garde le plugin voisin", () => {
    const connector = plugin({
      entryId: "c1",
      tool: {
        id: "github",
        kind: "connector",
        name: "GitHub",
        transport: "http",
        url: "https://api.githubcopilot.com/mcp/",
      },
    });
    const message = parse(discovered({ entries: [connector, plugin()] })) as {
      entries: { entryId: string }[];
      truncated: boolean;
    };
    expect(message.entries.map((entry) => entry.entryId)).toEqual(["aB3_-xYz0123456789ABCD"]);
    expect(message.truncated).toBe(true);
  });

  it("écarte une entrée refusée pour un motif de connecteur disparu", () => {
    expect(
      dropped(discovered({ entries: [refused({ refusal: "secret_in_args", kind: "connector" })] })),
    ).toBeNull();
    expect(dropped(discovered({ entries: [refused({ refusal: "secret_in_args" })] }))).toBeNull();
  });

  it("une entrée sans secretCount passe ; avec secretCount ou storableSecretCount elle est écartée", () => {
    expect(parse(discovered())).not.toBeNull();
    expect(dropped(discovered({ entries: [plugin({ secretCount: 0 })] }))).toBeNull();
    expect(dropped(discovered({ entries: [plugin({ storableSecretCount: 0 })] }))).toBeNull();
  });
});

describe("tools.discovered : charges hostiles (#148, #290)", () => {
  it.each([
    ["sources absentes", { sources: undefined }],
    ["sources n'est pas une liste", { sources: {} }],
    ["entries absentes", { entries: undefined }],
    ["entries n'est pas une liste", { entries: "x" }],
    ["truncated absent", { truncated: undefined }],
    ["truncated textuel", { truncated: "false" }],
    [
      "trop d'états de source",
      {
        sources: Array.from({ length: MAX_DISCOVERY_SOURCE_REPORTS + 1 }, () => ({
          source: "claude_code_plugins",
          state: "ok",
        })),
      },
    ],
    [
      "trop d'entrées",
      {
        entries: Array.from({ length: MAX_DISCOVERED_TOOLS + 1 }, (_, i) =>
          plugin({ entryId: `e${i}` }),
        ),
      },
    ],
    ["état inconnu", { sources: [{ source: "claude_code_plugins", state: "locked" }] }],
    ["état non textuel", { sources: [{ source: "claude_code_plugins", state: 1 }] }],
    [
      "champ en trop dans une source (chemin)",
      { sources: [{ source: "claude_code_plugins", state: "ok", path: "/home/louis/.claude" }] },
    ],
  ])("rejette : %s", (_name, over) => {
    expect(parse(discovered(over))).toBeNull();
  });

  it.each([
    ["entryId vide", { entryId: "" }],
    ["entryId avec un chemin", { entryId: "../../etc/passwd" }],
    ["entryId trop long", { entryId: "a".repeat(65) }],
    ["entryId non textuel", { entryId: 7 }],
    ["origines vides", { origins: [] }],
    ["origines hors liste", { origins: "claude_code_plugins" }],
    [
      "origine en double",
      { origins: [{ source: "claude_code_plugins" }, { source: "claude_code_plugins" }] },
    ],
    ["plugin trop long", { plugin: "p".repeat(81) }],
    ["version de plugin trop longue", { pluginVersion: "1".repeat(65) }],
    ["secret en clair (champ env)", { env: { GITHUB_TOKEN: "ghp_x" } }],
    ["chemin absolu du plugin", { tool: { id: "o", kind: "plugin", name: "o", path: "/home/x" } }],
    ["chemin avec ..", { tool: { id: "o", kind: "plugin", name: "o", path: "../x" } }],
    ["lecteur Windows", { tool: { id: "o", kind: "plugin", name: "o", path: "C:\\x" } }],
    [
      "plugin avec un transport",
      { tool: { id: "o", kind: "plugin", name: "o", path: "x", transport: "http" } },
    ],
    [
      "plugin avec une commande",
      { tool: { id: "o", kind: "plugin", name: "o", path: "x", command: "npx x" } },
    ],
    [
      "identifiant réservé au navigateur",
      { tool: { id: "browser", kind: "plugin", name: "o", path: "x" } },
    ],
    ["identifiant hors slug", { tool: { id: "Mon Plugin", kind: "plugin", name: "o", path: "x" } }],
    [
      "nom avec un caractère de contrôle",
      { tool: { id: "o", kind: "plugin", name: "a\u0007b", path: "x" } },
    ],
    ["sorte navigateur", { tool: { id: "browser", kind: "browser", name: "Navigateur" } }],
  ])("écarte une entrée : %s", (_name, over) => {
    expect(dropped(discovered({ entries: [plugin(over)] }))).toBeNull();
  });

  it("deux entrées de même entryId : la seconde est écartée", () => {
    const message = parse(discovered({ entries: [plugin(), plugin()] })) as {
      entries: unknown[];
      truncated: boolean;
    };
    expect(message.entries).toHaveLength(1);
    expect(message.truncated).toBe(true);
  });

  it("accepte un dossier de plugin dont le nom contient deux points", () => {
    expect(
      parse(
        discovered({
          entries: [
            plugin({ tool: { id: "o", kind: "plugin", name: "o", path: "mon..plugin/1" } }),
          ],
        }),
      ),
    ).not.toBeNull();
  });

  it("n'accepte jamais de champ de premier niveau inattendu", () => {
    expect(parse(discovered({ secrets: ["x"] }))).toBeNull();
  });

  it("une entrée refusée ne porte ni chemin ni référence", () => {
    expect(dropped(discovered({ entries: [refused({ path: "/home/x" })] }))).toBeNull();
    expect(dropped(discovered({ entries: [refused({ tool: plugin().tool })] }))).toBeNull();
  });

  it("rejette la commande tools.discover (mauvais sens)", () => {
    expect(parse({ type: "tools.discover" })).toBeNull();
  });
});

describe("tools.secrets_stored et tools.probed (#290)", () => {
  it("ne sont plus des événements du protocole : le message est ignoré", () => {
    expect(parse({ type: "tools.secrets_stored", requestId: "r1", results: [] })).toBeNull();
    expect(parse({ type: "tools.probed", requestId: "r1", outcome: "unreachable" })).toBeNull();
  });
});
