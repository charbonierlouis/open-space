import { describe, expect, it } from "vitest";
import {
  CONNECTOR_DRAFT_FIELDS,
  createClaudeConnectorDraft,
  type ConnectorDraftInput,
} from "./claude-connector-draft";

// Brouillon d'ajout d'un connecteur à Claude Code (#290) : les règles de validation du shared kernel
// (`tools.ts`) appliquées à l'identique du bridge, SANS secret. Le nom est celui du serveur dans
// Claude Code (slug) ; une commande locale est un programme nu et ses arguments, une adresse est en
// https (ou http vers la machine locale) sans identifiant, fragment ni paramètre secret.

const stdio: ConnectorDraftInput = {
  name: "depot-github",
  transport: "stdio",
  command: "npx -y @modelcontextprotocol/server-github",
};
const http: ConnectorDraftInput = {
  name: "documentation",
  transport: "http",
  url: "https://docs.example.com/mcp",
};

function created(input: ConnectorDraftInput) {
  const result = createClaudeConnectorDraft(input);
  if (!result.ok) throw new Error(`refusé : ${result.error.message}`);
  return result.value;
}

function refusal(input: ConnectorDraftInput) {
  const result = createClaudeConnectorDraft(input);
  if (result.ok) throw new Error("devait être refusé");
  return result.error;
}

describe("nom du connecteur (nom du serveur dans Claude Code)", () => {
  it("est rogné", () => {
    expect(created({ ...stdio, name: "  depot-github  " }).name).toBe("depot-github");
  });

  it.each(["", "   ", "GitHub", "a b", "-a", "a-", "a--b", "é", "x".repeat(41)])(
    "refuse le nom %j (slug en minuscules, chiffres et tirets, 40 caractères au plus)",
    (name) => {
      expect(refusal({ ...stdio, name })).toMatchObject({ code: "invalid", field: "name" });
    },
  );

  it("ne propose pas le nom réservé du navigateur", () => {
    expect(refusal({ ...http, name: "browser" })).toMatchObject({ field: "name" });
  });
});

describe("transport", () => {
  it("est requis et connu", () => {
    expect(refusal({ ...http, transport: undefined })).toMatchObject({ field: "transport" });
    expect(refusal({ ...http, transport: "ws" as "http" })).toMatchObject({ field: "transport" });
  });
});

describe("connecteur stdio", () => {
  it("garde le nom et la commande (programme et arguments), sans URL", () => {
    expect(created(stdio)).toEqual({
      name: "depot-github",
      transport: "stdio",
      command: "npx -y @modelcontextprotocol/server-github",
    });
  });

  it("exige une commande, et refuse une URL", () => {
    expect(refusal({ ...stdio, command: undefined })).toMatchObject({ field: "command" });
    expect(refusal({ ...stdio, command: "  " })).toMatchObject({ field: "command" });
    expect(refusal({ ...stdio, url: "https://x.example.com" })).toMatchObject({ field: "url" });
  });

  it("borne la longueur de la commande et refuse les retours à la ligne", () => {
    expect(refusal({ ...stdio, command: "x".repeat(301) })).toMatchObject({ field: "command" });
    expect(refusal({ ...stdio, command: "npx a\nrm -rf /" })).toMatchObject({ field: "command" });
  });

  it.each([
    "npx a; rm -rf /",
    "npx a | sh",
    "npx a && b",
    "npx $HOME",
    "npx `id`",
    "npx a > fichier",
    "npx a < fichier",
  ])("refuse un métacaractère de shell : %j", (command) => {
    expect(refusal({ ...stdio, command })).toMatchObject({ code: "invalid", field: "command" });
  });

  it.each([
    "npx -y tokenizer-mcp",
    "uvx mcp-server-git",
    "docker run x",
    "node",
    "npx -y @modelcontextprotocol/server-github",
  ])("accepte une commande sans secret (pas de faux positif) : %s", (command) => {
    expect(created({ ...stdio, command }).transport).toBe("stdio");
  });

  it.each([
    "npx x --token abc",
    "npx x --api-key=abc",
    "GITHUB_TOKEN=abc npx x",
    "npx x ghp_abcdefghijklmnop",
    "npx x sk-abcdefghijklmnop",
    "curl -H Authorization:xyz",
    "npx x --password hunter2",
  ])("refuse une commande qui porte un secret : %s", (command) => {
    expect(refusal({ ...stdio, command })).toMatchObject({ code: "invalid", field: "command" });
  });

  it.each([
    ['npx "mon serveur"', "guillemet double"],
    ["npx 'x'", "guillemet simple"],
    ["npx a\\ b", "barre oblique inverse"],
  ])("refuse %s (%s)", (command) => {
    const error = refusal({ ...stdio, command });
    expect(error).toMatchObject({ code: "invalid", field: "command" });
    expect(error.message).toMatch(/guillemet/i);
  });

  it.each(["./serveur --x", "/usr/bin/node x.js", "../x", "-y serveur", "~/bin/x"])(
    "refuse le programme qui n'est pas un nom nu : %s",
    (command) => {
      const error = refusal({ ...stdio, command });
      expect(error).toMatchObject({ code: "invalid", field: "command" });
      expect(error.message).toMatch(/nom de programme/i);
    },
  );
});

describe("connecteur http ou sse", () => {
  it.each(["http", "sse"] as const)("accepte une URL https en %s", (transport) => {
    expect(created({ ...http, transport })).toEqual({
      name: "documentation",
      transport,
      url: "https://docs.example.com/mcp",
    });
  });

  it.each(["http://127.0.0.1:8080/mcp", "http://localhost:3001/sse", "http://[::1]:9/mcp"])(
    "accepte l'URL locale %s",
    (url) => {
      expect(created({ ...http, url })).toMatchObject({ url });
    },
  );

  it.each([
    ["tabulation", "https://bon.example\t.pirate.com/mcp"],
    ["retour à la ligne", "https://docs.example.com/\nmcp"],
    ["espace", "https://docs.example.com/m cp"],
    ["caractère de contrôle", "https://docs.example.com/\u0001mcp"],
  ])("refuse une URL qui contient un caractère blanc ou de contrôle : %s", (_label, url) => {
    expect(refusal({ ...http, url })).toMatchObject({ field: "url" });
  });

  it("exige une URL, et refuse une commande", () => {
    expect(refusal({ ...http, url: undefined })).toMatchObject({ field: "url" });
    expect(refusal({ ...http, command: "npx x" })).toMatchObject({ field: "command" });
  });

  it.each([
    "http://example.com/mcp",
    "ftp://example.com/mcp",
    "javascript:alert(1)",
    "pas une url",
    "https://",
    `https://example.com/${"a".repeat(500)}`,
  ])("refuse l'URL %s", (url) => {
    expect(refusal({ ...http, url })).toMatchObject({ code: "invalid", field: "url" });
  });

  it("refuse les identifiants dans l'URL", () => {
    expect(refusal({ ...http, url: "https://user:pass@docs.example.com/mcp" })).toMatchObject({
      field: "url",
    });
    expect(refusal({ ...http, url: "https://user@docs.example.com/mcp" })).toMatchObject({
      field: "url",
    });
  });

  it.each(["?token=abc", "?api_key=abc", "?secret=x", "?auth=x", "?lang=fr&password=x"])(
    "refuse un paramètre qui désigne un secret : %s",
    (query) => {
      expect(refusal({ ...http, url: `https://docs.example.com/mcp${query}` })).toMatchObject({
        field: "url",
      });
    },
  );

  it("refuse un fragment", () => {
    expect(refusal({ ...http, url: "https://docs.example.com/mcp#access_token=x" })).toMatchObject({
      field: "url",
    });
  });

  it("garde l'adresse telle que saisie (rognée) et un paramètre anodin", () => {
    expect(created({ ...http, url: "  https://docs.example.com/mcp?lang=fr " })).toMatchObject({
      url: "https://docs.example.com/mcp?lang=fr",
    });
  });
});

describe("aucun secret dans le brouillon", () => {
  it("ne garde que les champs connus, même si l'entrée en porte d'autres", () => {
    const draft = created({
      ...stdio,
      token: "ghp_secret",
      env: { GITHUB_TOKEN: "x" },
      headers: { Authorization: "Bearer x" },
    } as ConnectorDraftInput);
    expect(Object.keys(draft).every((key) => CONNECTOR_DRAFT_FIELDS.includes(key as never))).toBe(
      true,
    );
    expect(JSON.stringify(draft)).not.toMatch(/ghp_secret|Bearer|GITHUB_TOKEN/);
  });

  it("la liste des champs n'a aucun nom de secret", () => {
    expect(CONNECTOR_DRAFT_FIELDS.join(" ")).not.toMatch(
      /token|secret|password|key|header|env|credential|auth/i,
    );
  });
});
