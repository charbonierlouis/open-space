import {
  MAX_DISCOVERED_TOOL_ORIGINS,
  MAX_DISCOVERED_TOOLS,
  MAX_DISCOVERY_SOURCE_REPORTS,
  MAX_STORED_SECRETS_ENTRIES,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseBridgeEvent } from "./parse-bridge-event";

type Json = Record<string, unknown>;

const parse = (value: unknown) => parseBridgeEvent(JSON.stringify(value));

const connector = (over: Json = {}): Json => ({
  entryId: "aB3_-xYz0123456789ABCD",
  origins: [{ source: "claude_code_user" }],
  secretCount: 0,
  storableSecretCount: 0,
  importable: true,
  tool: {
    id: "github",
    kind: "connector",
    name: "GitHub",
    transport: "http",
    url: "https://api.githubcopilot.com/mcp/",
  },
  ...over,
});

const refused = (over: Json = {}): Json => ({
  entryId: "refused-1",
  origins: [{ source: "claude_desktop" }],
  secretCount: 1,
  storableSecretCount: 1,
  importable: false,
  refusal: "secret_in_args",
  kind: "connector",
  name: "Serveur piégé",
  transport: "stdio",
  ...over,
});

const discovered = (over: Json = {}): Json => ({
  type: "tools.discovered",
  sources: [{ source: "claude_code_user", state: "ok" }],
  entries: [connector()],
  truncated: false,
  ...over,
});

/**
 * Une entrée invalide est ÉCARTÉE (jamais relayée) : le message passe avec `truncated: true`. Renvoie
 * `null` dans ce cas ; sinon le message tel que reçu (ou un texte si le message est rejeté en entier).
 */
const dropped = (value: unknown) => {
  const message = parse(value) as { entries: unknown[]; truncated: boolean } | null;
  if (message === null) return "message rejeté en entier";
  return message.entries.length === 0 && message.truncated ? null : message;
};

const withTool = (tool: Json) => discovered({ entries: [connector({ tool })] });

describe("tools.discovered : message valide (#148)", () => {
  it("accepte une réponse complète", () => {
    const message = discovered({
      sources: [
        { source: "claude_code_user", state: "ok" },
        { source: "claude_code_project", state: "ok" },
        { source: "claude_code_plugins", state: "absent" },
        { source: "claude_desktop", state: "too_large" },
        { source: "claude_code_project", state: "invalid", project: "mon-projet" },
      ],
      entries: [
        connector({
          origins: [
            { source: "claude_code_project", project: "mon-projet" },
            { source: "claude_desktop" },
          ],
          secretCount: 2,
        }),
        refused(),
        connector({
          entryId: "plugin-1",
          importable: true,
          plugin: "outils@marche",
          pluginVersion: "1.2.3",
          tool: { id: "outils", kind: "plugin", name: "outils", path: "outils/1.2.3" },
        }),
        connector({
          entryId: "stdio-1",
          tool: {
            id: "fichiers",
            kind: "connector",
            name: "Fichiers",
            transport: "stdio",
            command: "npx -y @modelcontextprotocol/server-filesystem",
          },
        }),
      ],
      truncated: true,
    });
    expect(parse(message)).toMatchObject({ type: "tools.discovered", truncated: true });
  });

  it("accepte une réponse vide", () => {
    expect(parse(discovered({ entries: [] }))).toMatchObject({ type: "tools.discovered" });
  });
});

describe("tools.discovered : une entrée fautive n'invalide pas la liste (#148)", () => {
  const entriesOf = (value: unknown) =>
    (parse(value) as { entries: { entryId: string }[]; truncated: boolean } | null)!;

  it("écarte l'entrée hostile, garde les autres, et signale truncated", () => {
    const hostile = connector({
      entryId: "hostile",
      tool: {
        id: "x",
        kind: "connector",
        name: "X",
        transport: "stdio",
        command: "npx x --token abc",
      },
    });
    const message = entriesOf(discovered({ entries: [connector(), hostile, refused()] }));
    expect(message.entries.map((e) => e.entryId)).toEqual(["aB3_-xYz0123456789ABCD", "refused-1"]);
    expect(message.truncated).toBe(true);
    expect(JSON.stringify(message)).not.toContain("--token");
  });

  it("ne change pas truncated quand toutes les entrées sont valides", () => {
    expect(entriesOf(discovered({ entries: [connector()] })).truncated).toBe(false);
  });

  it("garde truncated: true du bridge", () => {
    expect(entriesOf(discovered({ truncated: true })).truncated).toBe(true);
  });

  it("une entrée écartée ne laisse passer aucun champ en trop des autres", () => {
    const message = entriesOf(
      discovered({ entries: [connector({ env: { T: "ghp_x" } }), connector({ entryId: "ok1" })] }),
    );
    expect(message.entries.map((e) => e.entryId)).toEqual(["ok1"]);
    expect(JSON.stringify(message)).not.toContain("ghp_x");
  });
});

describe("tools.discovered : charges hostiles (#148)", () => {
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
          source: "claude_code_user",
          state: "ok",
        })),
      },
    ],
    [
      "trop d'entrées",
      {
        entries: Array.from({ length: MAX_DISCOVERED_TOOLS + 1 }, (_, i) =>
          connector({ entryId: `e${i}` }),
        ),
      },
    ],
    ["source inconnue", { sources: [{ source: "claude_ai", state: "ok" }] }],
    ["état inconnu", { sources: [{ source: "claude_desktop", state: "locked" }] }],
    ["état non textuel", { sources: [{ source: "claude_desktop", state: 1 }] }],
    [
      "projet sur une source qui n'en a pas",
      {
        sources: [{ source: "claude_desktop", state: "ok", project: "x" }],
      },
    ],
    [
      "projet trop long",
      {
        sources: [{ source: "claude_code_project", state: "ok", project: "x".repeat(256) }],
      },
    ],
    [
      "champ en trop dans une source (chemin)",
      {
        sources: [{ source: "claude_desktop", state: "ok", path: "/home/louis/.config" }],
      },
    ],
  ])("rejette : %s", (_name, over) => {
    expect(parse(discovered(over))).toBeNull();
  });

  it.each([
    ["entryId vide", { entryId: "" }],
    ["entryId avec un chemin", { entryId: "../../etc/passwd" }],
    ["entryId avec des espaces", { entryId: "a b" }],
    ["entryId trop long", { entryId: "a".repeat(65) }],
    ["entryId non textuel", { entryId: 7 }],
    ["origines vides", { origins: [] }],
    ["origines hors liste", { origins: "claude_desktop" }],
    ["origine inconnue", { origins: [{ source: "autre" }] }],
    [
      "origine en double",
      { origins: [{ source: "claude_desktop" }, { source: "claude_desktop" }] },
    ],
    [
      "origine avec un chemin de projet",
      {
        origins: [{ source: "claude_code_project", project: "p", path: "/home/louis/p" }],
      },
    ],
    [
      "projet sur une origine non projet",
      { origins: [{ source: "claude_desktop", project: "p" }] },
    ],
    ["secretCount négatif", { secretCount: -1 }],
    ["secretCount au-delà du plafond", { secretCount: 100 }],
    ["secretCount décimal", { secretCount: 1.5 }],
    ["secretCount textuel", { secretCount: "2" }],
    ["storableSecretCount absent", { storableSecretCount: undefined }],
    ["storableSecretCount négatif", { storableSecretCount: -1 }],
    ["storableSecretCount décimal", { storableSecretCount: 0.5 }],
    ["storableSecretCount textuel", { storableSecretCount: "0" }],
    ["storableSecretCount au-delà de secretCount", { secretCount: 1, storableSecretCount: 2 }],
    [
      "origines au-delà de la borne",
      {
        origins: Array.from({ length: MAX_DISCOVERED_TOOL_ORIGINS + 1 }, (_, i) => ({
          source: "claude_code_project",
          project: `p${i}`,
        })),
      },
    ],
    ["plugin trop long", { plugin: "p".repeat(81) }],
    ["version de plugin trop longue", { pluginVersion: "1".repeat(65) }],
    ["secret en clair (champ env)", { env: { GITHUB_TOKEN: "ghp_x" } }],
    ["en-têtes en clair", { headers: { Authorization: "Bearer x" } }],
  ])("rejette une entrée : %s", (_name, over) => {
    expect(dropped(discovered({ entries: [connector(over)] }))).toBeNull();
  });

  it("accepte des secrets non rangeables (URL, ${VAR}) : storableSecretCount inférieur à secretCount", () => {
    expect(
      parse(discovered({ entries: [connector({ secretCount: 3, storableSecretCount: 1 })] })),
    ).not.toBeNull();
  });

  it("accepte des origines jusqu'à MAX_DISCOVERED_TOOL_ORIGINS", () => {
    const origins = Array.from({ length: MAX_DISCOVERED_TOOL_ORIGINS }, (_, i) => ({
      source: "claude_code_project",
      project: `p${i}`,
    }));
    expect(origins).toHaveLength(32);
    expect(parse(discovered({ entries: [connector({ origins })] }))).not.toBeNull();
  });

  it("deux entrées de même entryId : la seconde est écartée", () => {
    const message = parse(discovered({ entries: [connector(), connector()] })) as {
      entries: unknown[];
      truncated: boolean;
    };
    expect(message.entries).toHaveLength(1);
    expect(message.truncated).toBe(true);
  });

  it.each([
    ["URL avec identifiants", { url: "https://user:pass@example.com/mcp" }],
    ["URL avec fragment", { url: "https://example.com/mcp#access_token=x" }],
    ["URL avec jeton en paramètre", { url: "https://example.com/mcp?api_key=abc" }],
    [
      "URL avec un jeton connu en valeur de paramètre",
      { url: "https://example.com/mcp?k=ghp_abcdefghijklmnop" },
    ],
    [
      "URL avec un jeton connu dans le chemin",
      { url: "https://example.com/s/sk-ant-abcdefghijklmnop/mcp" },
    ],
    ["URL en http hors de la machine", { url: "http://example.com/mcp" }],
    ["URL javascript", { url: "javascript:alert(1)" }],
    ["URL illisible", { url: "pas une url" }],
    ["URL trop longue", { url: `https://example.com/${"a".repeat(500)}` }],
    ["URL absente", { url: undefined }],
    ["commande en plus d'une URL", { command: "npx serveur" }],
    ["chemin en plus d'une URL", { path: "p" }],
    ["transport inconnu", { transport: "ws" }],
    ["transport absent", { transport: undefined }],
    ["identifiant hors slug", { id: "Mon Serveur" }],
    ["identifiant réservé au navigateur", { id: "browser" }],
    ["identifiant trop long", { id: "a".repeat(41) }],
    ["nom vide", { name: "" }],
    ["nom trop long", { name: "n".repeat(81) }],
    ["nom avec un caractère de contrôle", { name: "a\u0007b" }],
    ["sorte navigateur", { kind: "browser" }],
    ["sorte inconnue", { kind: "agent" }],
    ["champ en trop dans la référence (env)", { env: { TOKEN: "x" } }],
    ["champ en trop dans la référence (headers)", { headers: { Authorization: "x" } }],
  ])("rejette une référence importable : %s", (_name, over) => {
    expect(dropped(withTool(over))).toBeNull();
  });

  it.each([
    ["secret dans les arguments", "npx serveur --token abc"],
    ["jeton connu en argument", "npx serveur ghp_abcdefghijklmnop"],
    ["métacaractère de shell", "npx serveur; rm -rf /"],
    ["substitution", "npx serveur $(whoami)"],
    ["variable d'environnement", "npx serveur ${HOME}"],
    ["guillemet", 'npx "serveur"'],
    ["barre oblique inverse", "npx C:\\serveur"],
    ["programme en chemin absolu", "/usr/bin/node serveur.js"],
    ["programme en chemin relatif", "./serveur"],
    ["programme sous forme d'option", "--version"],
    ["commande vide", ""],
    ["commande trop longue", `npx ${"a".repeat(300)}`],
    ["retour à la ligne", "npx a\nrm b"],
  ])("rejette une commande stdio : %s", (_name, command) => {
    expect(
      dropped(withTool({ id: "x", kind: "connector", name: "X", transport: "stdio", command })),
    ).toBeNull();
  });

  it("rejette une commande stdio accompagnée d'une URL", () => {
    expect(
      dropped(
        withTool({
          id: "x",
          kind: "connector",
          name: "X",
          transport: "stdio",
          command: "npx x",
          url: "https://example.com",
        }),
      ),
    ).toBeNull();
  });

  it.each([
    ["chemin absolu", "/home/louis/.claude/plugins/x"],
    ["chemin Windows", "C:\\Users\\louis\\x"],
    ["chemin UNC", "\\\\serveur\\partage"],
    ["tilde", "~/plugins/x"],
    ["segment parent", "a/../../b"],
    ["segment parent Windows", "a\\..\\b"],
    ["vide", ""],
    ["caractère de contrôle", "a\u0000b"],
    ["trop long", "a".repeat(301)],
  ])("rejette un chemin de plugin : %s", (_name, path) => {
    expect(dropped(withTool({ id: "x", kind: "plugin", name: "X", path }))).toBeNull();
  });

  it("rejette un plugin qui porte un transport, une URL ou une commande", () => {
    for (const extra of [{ transport: "http" }, { url: "https://a.b" }, { command: "npx x" }]) {
      expect(
        dropped(withTool({ id: "x", kind: "plugin", name: "X", path: "x/1", ...extra })),
      ).toBeNull();
    }
  });

  it("accepte un dossier de plugin dont le nom contient deux points", () => {
    expect(
      parse(withTool({ id: "x", kind: "plugin", name: "X", path: "mon..plugin/1" })),
    ).not.toBeNull();
  });

  it("accepte http vers la machine locale", () => {
    expect(
      parse(
        withTool({
          id: "local",
          kind: "connector",
          name: "Local",
          transport: "sse",
          url: "http://127.0.0.1:8080/sse",
        }),
      ),
    ).not.toBeNull();
  });

  it.each([
    ["motif inconnu", { refusal: "dangereux" }],
    ["motif absent", { refusal: undefined }],
    ["sorte navigateur", { kind: "browser" }],
    ["nom vide", { name: "" }],
    ["nom trop long", { name: "n".repeat(81) }],
    ["transport hors liste", { transport: "ws" }],
    ["commande portée par une entrée refusée", { command: "npx serveur --token abc" }],
    ["URL portée par une entrée refusée", { url: "https://example.com/?token=abc" }],
    ["chemin porté par une entrée refusée", { path: "/home/louis/.claude" }],
    [
      "référence portée par une entrée refusée",
      {
        tool: { id: "x", kind: "connector", name: "x", transport: "stdio", command: "npx x" },
      },
    ],
  ])("rejette une entrée refusée : %s", (_name, over) => {
    expect(dropped(discovered({ entries: [refused(over)] }))).toBeNull();
  });

  it("accepte une entrée refusée sans transport", () => {
    expect(
      parse(
        discovered({
          entries: [refused({ transport: undefined, refusal: "unsupported_transport" })],
        }),
      ),
    ).not.toBeNull();
  });

  it("n'accepte jamais de champ de premier niveau inattendu", () => {
    expect(parse(discovered({ configPath: "/home/louis/.claude.json" }))).toBeNull();
  });

  it("rejette la commande tools.discover (mauvais sens)", () => {
    expect(parse({ type: "tools.discover" })).toBeNull();
    expect(parse({ type: "tools.store_secrets", requestId: "r", entries: [] })).toBeNull();
  });
});

describe("tools.secrets_stored (#148)", () => {
  const stored = (over: Json = {}): Json => ({
    type: "tools.secrets_stored",
    requestId: "req_1",
    results: [{ entryId: "e1", toolId: "github", outcome: "stored" }],
    ...over,
  });

  it("accepte une réponse valide, et une liste vide", () => {
    expect(parse(stored())).toMatchObject({ type: "tools.secrets_stored" });
    expect(parse(stored({ results: [] }))).not.toBeNull();
  });

  it.each([
    ["requestId absent", { requestId: undefined }],
    ["requestId hors motif", { requestId: "a b" }],
    ["requestId trop long", { requestId: "a".repeat(65) }],
    ["requestId non textuel", { requestId: 3 }],
    ["results absent", { results: undefined }],
    ["results n'est pas une liste", { results: {} }],
    [
      "trop de résultats",
      {
        results: Array.from({ length: MAX_STORED_SECRETS_ENTRIES + 1 }, (_, i) => ({
          entryId: `e${i}`,
          toolId: "github",
          outcome: "stored",
        })),
      },
    ],
    ["résultat nul", { results: [null] }],
    ["issue inconnue", { results: [{ entryId: "e1", toolId: "github", outcome: "peut-être" }] }],
    ["entryId hors motif", { results: [{ entryId: "../x", toolId: "github", outcome: "stored" }] }],
    ["toolId hors slug", { results: [{ entryId: "e1", toolId: "Git Hub", outcome: "stored" }] }],
    [
      "valeur de secret en clair",
      {
        results: [{ entryId: "e1", toolId: "github", outcome: "stored", value: "ghp_x" }],
      },
    ],
    ["champ en trop", { secrets: { TOKEN: "x" } }],
  ])("rejette : %s", (_name, over) => {
    expect(parse(stored(over))).toBeNull();
  });
});
