import { describe, expect, it } from "vitest";
import { createClaudeConnectorDraft } from "./claude-connector-draft";
import {
  MAX_REGISTRY_DESCRIPTION_LENGTH,
  connectorPrefillOf,
  MAX_REGISTRY_SUGGESTIONS,
  suggestionFromRegistryEntry,
  suggestionsFromRegistry,
  type RegistryEntry,
} from "./connector-registry";

// Le registre officiel MCP est une donnée NON fiable (#195) : une entrée n'est proposée que si
// elle respecte les règles des outils (https, aucun secret, nom valide) ; le reste est écarté.

const notion: RegistryEntry = {
  name: "com.notion/mcp",
  description: "Le serveur officiel de Notion.",
  remotes: [
    { type: "sse", url: "https://mcp.notion.com/sse", headers: [] },
    { type: "streamable-http", url: "https://mcp.notion.com/mcp", headers: [] },
  ],
  packages: [],
};

const entry = (overrides: Partial<RegistryEntry>): RegistryEntry => ({
  name: "acme/serveur",
  description: "",
  remotes: [],
  packages: [],
  ...overrides,
});

describe("entrée du registre vers suggestion", () => {
  it("un serveur distant https devient connectable, en préférant streamable-http à sse", () => {
    expect(suggestionFromRegistryEntry(notion)).toEqual({
      kind: "connectable",
      name: "com.notion/mcp",
      description: "Le serveur officiel de Notion.",
      url: "https://mcp.notion.com/mcp",
      transport: "http",
    });
  });

  it("garde sse quand c'est le seul transport valide", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({ remotes: [{ type: "sse", url: "https://acme.test/sse", headers: [] }] }),
    );
    expect(suggestion).toMatchObject({ kind: "connectable", transport: "sse" });
  });

  it("le titre, s'il existe, sert de nom", () => {
    const suggestion = suggestionFromRegistryEntry({ ...notion, title: "Notion" });
    expect(suggestion).toMatchObject({ name: "Notion" });
  });

  it("l'adresse proposée est toujours acceptée par le brouillon de connecteur", () => {
    const suggestion = suggestionFromRegistryEntry({ ...notion, title: "Notion" });
    if (suggestion?.kind !== "connectable") throw new Error("connectable attendu");
    const prefill = connectorPrefillOf(suggestion);
    expect(prefill).not.toBeNull();
    expect(createClaudeConnectorDraft(prefill!).ok).toBe(true);
  });

  it("connectorPrefillOf : nom de serveur (slug), transport et adresse du formulaire d'ajout (#290)", () => {
    const suggestion = suggestionFromRegistryEntry({ ...notion, title: "Notion Pro" });
    expect(connectorPrefillOf(suggestion!)).toEqual({
      name: "notion-pro",
      transport: "http",
      url: "https://mcp.notion.com/mcp",
    });
  });

  it("connectorPrefillOf : une clé d'accès garde l'adresse (la clé se saisit sur l'ordinateur)", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({
        title: "Acme",
        remotes: [
          {
            type: "streamable-http",
            url: "https://acme.test/mcp",
            headers: [{ name: "X-Api-Key", isRequired: true, isSecret: true }],
          },
        ],
      }),
    );
    expect(suggestion).toMatchObject({ kind: "key_required" });
    expect(connectorPrefillOf(suggestion!)).toEqual({
      name: "acme",
      transport: "http",
      url: "https://acme.test/mcp",
    });
  });

  it("connectorPrefillOf : une installation locale n'est pas préremplie (rien à ajouter en un clic)", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({ packages: [{ registryType: "npm", identifier: "@acme/serveur" }] }),
    );
    expect(suggestion).toMatchObject({ kind: "local_install" });
    expect(connectorPrefillOf(suggestion!)).toBeNull();
  });

  it("un en-tête facultatif n'empêche pas la connexion en un clic", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({
        remotes: [
          {
            type: "streamable-http",
            url: "https://acme.test/mcp",
            headers: [{ name: "X-Region", isRequired: false, isSecret: false }],
          },
        ],
      }),
    );
    expect(suggestion).toMatchObject({ kind: "connectable" });
  });

  it("un seul en-tête secret obligatoire : clé d'accès via « Avancé »", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({
        name: "ai.smithery/smithery-notion",
        remotes: [
          {
            type: "streamable-http",
            url: "https://server.smithery.ai/@smithery/notion/mcp",
            headers: [{ name: "Authorization", isRequired: true, isSecret: true }],
          },
        ],
      }),
    );
    expect(suggestion).toEqual({
      kind: "key_required",
      name: "ai.smithery/smithery-notion",
      description: "",
      url: "https://server.smithery.ai/@smithery/notion/mcp",
      transport: "http",
      headerName: "Authorization",
    });
  });

  it("préfère un remote connectable à un remote qui demande une clé", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({
        remotes: [
          {
            type: "streamable-http",
            url: "https://acme.test/cle",
            headers: [{ name: "Authorization", isRequired: true, isSecret: true }],
          },
          { type: "sse", url: "https://acme.test/sse", headers: [] },
        ],
      }),
    );
    expect(suggestion).toMatchObject({ kind: "connectable", url: "https://acme.test/sse" });
  });

  it("écarte un remote dont l'en-tête obligatoire n'est pas secret, ou plusieurs en-têtes obligatoires", () => {
    const remote = (headers: RegistryEntry["remotes"][number]["headers"]) =>
      entry({ remotes: [{ type: "streamable-http", url: "https://acme.test/mcp", headers }] });
    expect(
      suggestionFromRegistryEntry(
        remote([{ name: "X-Tenant", isRequired: true, isSecret: false }]),
      ),
    ).toBeNull();
    expect(
      suggestionFromRegistryEntry(
        remote([
          { name: "Authorization", isRequired: true, isSecret: true },
          { name: "X-Api-Key", isRequired: true, isSecret: true },
        ]),
      ),
    ).toBeNull();
  });

  it("écarte un nom d'en-tête illisible", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({
        remotes: [
          {
            type: "streamable-http",
            url: "https://acme.test/mcp",
            headers: [{ name: "Auth\r\nX: 1", isRequired: true, isSecret: true }],
          },
        ],
      }),
    );
    expect(suggestion).toBeNull();
  });

  it.each([
    ["http en clair", "http://acme.test/mcp"],
    ["http local", "http://127.0.0.1:8080/mcp"],
    ["identifiants dans l'adresse", "https://user:pass@acme.test/mcp"],
    ["secret en paramètre", "https://acme.test/mcp?api_key=abc"],
    ["fragment", "https://acme.test/mcp#access_token=x"],
    ["gabarit à remplir", "https://{tenant}.acme.test/mcp"],
    ["pas une adresse", "pas une adresse"],
    ["schéma inconnu", "ftp://acme.test/mcp"],
    ["tabulation dans l'hôte", "https://bon.test\t.pirate.com/mcp"],
    ["retour à la ligne dans l'adresse", "https://acme.test/\nmcp"],
    ["espace dans l'adresse", "https://acme.test/m cp"],
    ["localhost", "https://localhost/mcp"],
    ["boucle locale IPv4", "https://127.0.0.1/mcp"],
    ["boucle locale IPv6", "https://[::1]/mcp"],
    ["réseau privé 10/8", "https://10.1.2.3/mcp"],
    ["réseau privé 172.16/12", "https://172.20.0.1/mcp"],
    ["réseau privé 192.168/16", "https://192.168.1.10/mcp"],
    ["link-local IPv4", "https://169.254.169.254/mcp"],
    ["unique-local IPv6", "https://[fd00::1]/mcp"],
    ["link-local IPv6", "https://[fe80::1]/mcp"],
    ["domaine .local", "https://nas.local/mcp"],
    ["domaine .internal", "https://api.corp.internal/mcp"],
  ])("écarte un remote refusé par les règles des outils : %s", (_label, url) => {
    expect(
      suggestionFromRegistryEntry(
        entry({ remotes: [{ type: "streamable-http", url, headers: [] }] }),
      ),
    ).toBeNull();
  });

  it("écarte un transport inconnu", () => {
    expect(
      suggestionFromRegistryEntry(
        entry({ remotes: [{ type: "websocket", url: "https://acme.test/ws", headers: [] }] }),
      ),
    ).toBeNull();
  });

  it("une entrée qui n'a que des paquets est une installation locale, non connectable", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({
        name: "com.foreverworks/notion",
        description: "Notion en local.",
        packages: [{ registryType: "npm", identifier: "@foreverworks/mcp-notion" }],
      }),
    );
    expect(suggestion).toEqual({
      kind: "local_install",
      name: "com.foreverworks/notion",
      description: "Notion en local.",
      packages: [{ registryType: "npm", identifier: "@foreverworks/mcp-notion" }],
    });
  });

  it("un remote refusé mais un paquet disponible : installation locale", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({
        remotes: [{ type: "streamable-http", url: "http://acme.test/mcp", headers: [] }],
        packages: [{ registryType: "pypi", identifier: "acme-mcp" }],
      }),
    );
    expect(suggestion).toMatchObject({ kind: "local_install" });
  });

  it("écarte une entrée sans remote valide ni paquet", () => {
    expect(suggestionFromRegistryEntry(entry({}))).toBeNull();
  });

  it("écarte une entrée dont le nom ne donne aucun identifiant d'outil", () => {
    expect(suggestionFromRegistryEntry({ ...notion, name: "   ", title: undefined })).toBeNull();
    expect(suggestionFromRegistryEntry({ ...notion, name: "///" })).toBeNull();
  });

  it("tronque proprement un nom et une description trop longs, sans caractère de contrôle", () => {
    const suggestion = suggestionFromRegistryEntry({
      ...notion,
      name: "n".repeat(300),
      description: `Ligne un\n\u0000ligne deux ${"x".repeat(2000)}`,
    });
    if (suggestion === null) throw new Error("suggestion attendue");
    expect(suggestion.name).toHaveLength(80);
    expect(suggestion.description.length).toBeLessThanOrEqual(MAX_REGISTRY_DESCRIPTION_LENGTH);
    expect(suggestion.description.startsWith("Ligne un ligne deux ")).toBe(true);
    expect(suggestion.description.endsWith("…")).toBe(true);
    expect(suggestion.description).not.toMatch(/[\u0000-\u001f]/);
  });

  it("borne le nombre et la longueur des paquets d'une installation locale", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({
        packages: Array.from({ length: 20 }, (_, i) => ({
          registryType: "npm",
          identifier: `paquet-${i}`,
        })).concat([{ registryType: "npm", identifier: "p".repeat(500) }]),
      }),
    );
    if (suggestion?.kind !== "local_install") throw new Error("installation locale attendue");
    expect(suggestion.packages.length).toBeLessThanOrEqual(5);
    expect(suggestion.packages.every((p) => p.identifier.length <= 100)).toBe(true);
  });
});

describe("liste de suggestions", () => {
  const key = entry({
    name: "ai.smithery/notion",
    remotes: [
      {
        type: "streamable-http",
        url: "https://server.smithery.ai/notion/mcp",
        headers: [{ name: "Authorization", isRequired: true, isSecret: true }],
      },
    ],
  });
  const local = entry({
    name: "com.foreverworks/notion",
    packages: [{ registryType: "npm", identifier: "x" }],
  });

  it("classe les connectables d'abord, puis les clés, puis les installations locales", () => {
    const kinds = suggestionsFromRegistry([local, key, notion]).map((s) => s.kind);
    expect(kinds).toEqual(["connectable", "key_required", "local_install"]);
  });

  it("écarte ce qui est refusé et dédoublonne par nom", () => {
    const suggestions = suggestionsFromRegistry([notion, notion, entry({}), { ...notion }]);
    expect(suggestions).toHaveLength(1);
  });

  it("dédoublonne sans tenir compte de la casse", () => {
    const suggestions = suggestionsFromRegistry([notion, { ...notion, name: "COM.Notion/MCP" }]);
    expect(suggestions).toHaveLength(1);
  });

  it("ne renvoie jamais plus de résultats que la borne", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ ...notion, name: `acme/serveur-${i}` }));
    expect(suggestionsFromRegistry(many)).toHaveLength(MAX_REGISTRY_SUGGESTIONS);
  });
});

describe("texte du registre : caractères invisibles", () => {
  it("retire les caractères bidirectionnels et de largeur nulle du nom et de la description", () => {
    const suggestion = suggestionFromRegistryEntry(
      entry({
        title: "No\u202Etion\u200B\uFEFF",
        description: "\u2066Notes\u200E \u200Fpro\u2069 \u200Dok",
        remotes: [{ type: "streamable-http", url: "https://acme.test/mcp", headers: [] }],
      }),
    );
    expect(suggestion).toMatchObject({ name: "Notion", description: "Notes pro ok" });
  });
});
