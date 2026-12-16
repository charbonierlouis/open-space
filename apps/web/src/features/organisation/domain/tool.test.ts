import { describe, expect, it } from "vitest";
import {
  BROWSER_TOOL_ID,
  MAX_COMPANY_TOOLS,
  TOOL_FIELDS,
  addTool,
  createTool,
  slugifyToolName,
  type ToolDraft,
  type ToolRef,
} from "./tool";

const stdio: ToolDraft = {
  kind: "connector",
  name: "Dépôt GitHub",
  transport: "stdio",
  command: "npx -y @modelcontextprotocol/server-github",
};
const http: ToolDraft = {
  kind: "connector",
  name: "Documentation",
  transport: "http",
  url: "https://docs.example.com/mcp",
};

function created(draft: ToolDraft): ToolRef {
  const result = createTool(draft);
  if (!result.ok) throw new Error(`refusé : ${result.error.message}`);
  return result.value;
}

function refusal(draft: ToolDraft) {
  const result = createTool(draft);
  if (result.ok) throw new Error("devait être refusé");
  return result.error;
}

describe("identifiant stable d'un outil", () => {
  it("dérive un slug du nom quand aucun identifiant n'est donné", () => {
    expect(created(stdio).id).toBe("depot-github");
  });

  it("slugifie : accents retirés, minuscules, tirets", () => {
    expect(slugifyToolName("  Été & Co : Café !! ")).toBe("ete-co-cafe");
  });

  it("garde l'identifiant fourni s'il est un slug valide", () => {
    expect(created({ ...stdio, id: "gh" }).id).toBe("gh");
  });

  it.each(["", "GH", "a b", "-a", "a-", "a--b", "é", "x".repeat(41)])(
    "refuse l'identifiant %j",
    (id) => {
      expect(refusal({ ...stdio, id })).toMatchObject({ code: "invalid", field: "id" });
    },
  );

  it("réserve le slug « browser » au navigateur : un connecteur ou un plugin nommé « Browser » est refusé", () => {
    expect(refusal({ ...stdio, name: "Browser" })).toMatchObject({ code: "invalid", field: "id" });
    expect(refusal({ ...stdio, id: "browser" })).toMatchObject({ field: "id" });
    expect(refusal({ kind: "plugin", name: "Browser", path: "plugins/b" })).toMatchObject({
      field: "id",
    });
  });

  it("refuse un nom dont le slug est vide", () => {
    expect(refusal({ ...stdio, name: "???" })).toMatchObject({ code: "invalid", field: "id" });
  });
});

describe("nom", () => {
  it("est rogné", () => {
    expect(created({ ...stdio, name: "  GitHub  " }).name).toBe("GitHub");
  });

  it.each(["", "   ", "x".repeat(81)])("refuse le nom %j", (name) => {
    expect(refusal({ ...stdio, name })).toMatchObject({ code: "invalid", field: "name" });
  });
});

describe("connecteur stdio", () => {
  it("garde la commande (nom et arguments) et aucune URL", () => {
    expect(created(stdio)).toEqual({
      id: "depot-github",
      kind: "connector",
      name: "Dépôt GitHub",
      transport: "stdio",
      command: "npx -y @modelcontextprotocol/server-github",
    });
  });

  it("exige une commande", () => {
    expect(refusal({ ...stdio, command: undefined })).toMatchObject({ field: "command" });
    expect(refusal({ ...stdio, command: "  " })).toMatchObject({ field: "command" });
  });

  it("refuse une URL (réservée à http et sse)", () => {
    expect(refusal({ ...stdio, url: "https://x.example.com" })).toMatchObject({ field: "url" });
  });

  it("borne la longueur de la commande et refuse les retours à la ligne", () => {
    expect(refusal({ ...stdio, command: "x".repeat(301) })).toMatchObject({ field: "command" });
    expect(refusal({ ...stdio, command: "npx a\nrm -rf /" })).toMatchObject({ field: "command" });
  });

  it.each([
    "npx server; rm -rf x",
    "npx server | tee x",
    "npx server & x",
    "npx server && x",
    "npx $HOME/server",
    "npx `id`",
    "npx server > out",
    "npx server < in",
    "npx server\nrm x",
  ])("refuse un métacaractère de shell : %j", (command) => {
    expect(refusal({ ...stdio, command })).toMatchObject({ code: "invalid", field: "command" });
  });

  it.each([
    "npx -y tokenizer-mcp",
    "npx -y @scope/server --tokenizer fast",
    "uvx desk-tools --verbose",
    "npx -y @modelcontextprotocol/server-github",
  ])("accepte une commande sans secret (pas de faux positif) : %s", (command) => {
    expect(created({ ...stdio, command }).command).toBe(command);
  });

  it.each([
    "npx server ghp_abcdefghijklmnopqrstuvwxyz0123456789",
    "npx server gho_abcdefghijklmnopqrstuvwxyz0123456789",
    "npx server github_pat_11ABCDEFG0abcdefghijkl",
    "npx server sk-abcdefghijklmnop1234",
    "npx server xoxb-1234-5678-abcdef",
    "npx server xoxp-1234-5678-abcdef",
    "npx server AKIAABCDEFGHIJKLMNOP",
    "curl -H Authorization:xyz",
    "server Authorization: abc",
    "server Bearer abc123",
    "server Basic dXNlcjpwYXNz",
  ])("refuse un jeton connu ou un en-tête d'autorisation en argument : %s", (command) => {
    expect(refusal({ ...stdio, command })).toMatchObject({ code: "invalid", field: "command" });
  });

  it.each([
    "server --token=abc123",
    "server --api-key abc123",
    "server --password hunter2",
    "GITHUB_TOKEN=ghp_x server",
    "server --secret=x",
  ])("refuse une commande qui porte un secret : %s", (command) => {
    expect(refusal({ ...stdio, command })).toMatchObject({ code: "invalid", field: "command" });
  });
});

describe("connecteur http ou sse", () => {
  it.each(["http", "sse"] as const)("accepte une URL https en %s", (transport) => {
    expect(created({ ...http, transport })).toMatchObject({
      transport,
      url: "https://docs.example.com/mcp",
    });
  });

  it.each(["http://127.0.0.1:8080/mcp", "http://localhost:3001/sse", "http://[::1]:9/mcp"])(
    "accepte l'URL locale %s",
    (url) => {
      expect(created({ ...http, url }).url).toBe(url);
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
    "http://docs.example.com/mcp",
    "ftp://docs.example.com/mcp",
    "javascript:alert(1)",
    "pas une url",
    "https://",
    `https://docs.example.com/${"a".repeat(500)}`,
  ])("refuse l'URL %s", (url) => {
    expect(refusal({ ...http, url })).toMatchObject({ code: "invalid", field: "url" });
  });

  it("refuse une URL qui contient des identifiants", () => {
    expect(refusal({ ...http, url: "https://user:pass@docs.example.com/mcp" })).toMatchObject({
      field: "url",
    });
    expect(refusal({ ...http, url: "https://user@docs.example.com/mcp" })).toMatchObject({
      field: "url",
    });
  });

  it.each(["?token=abc", "?api_key=abc", "?key=abc", "?access_token=x", "?a=1&secret=2", "?sig=x"])(
    "refuse une query string suspecte %s",
    (query) => {
      expect(refusal({ ...http, url: `https://docs.example.com/mcp${query}` })).toMatchObject({
        field: "url",
      });
    },
  );

  it.each(["#access_token=abc", "#section", "#x"])(
    "refuse un fragment non vide %s (jeton de redirection OAuth)",
    (fragment) => {
      expect(refusal({ ...http, url: `https://docs.example.com/mcp${fragment}` })).toMatchObject({
        field: "url",
      });
    },
  );

  it("accepte une URL sans fragment ; un secret dans le chemin reste indétectable (limite assumée)", () => {
    expect(created({ ...http, url: "https://docs.example.com/mcp" }).url).toBe(
      "https://docs.example.com/mcp",
    );
  });

  it("accepte une query string anodine", () => {
    expect(created({ ...http, url: "https://docs.example.com/mcp?lang=fr" }).url).toBe(
      "https://docs.example.com/mcp?lang=fr",
    );
  });
});

describe("connecteur : transport", () => {
  it("est requis", () => {
    expect(refusal({ ...http, transport: undefined })).toMatchObject({ field: "transport" });
  });

  it("doit être connu", () => {
    expect(refusal({ ...http, transport: "ws" as "http" })).toMatchObject({ field: "transport" });
  });
});

describe("plugin local", () => {
  const plugin: ToolDraft = { kind: "plugin", name: "Mon plugin", path: "plugins/mon-plugin" };

  it("garde son chemin, sans transport", () => {
    expect(created(plugin)).toEqual({
      id: "mon-plugin",
      kind: "plugin",
      name: "Mon plugin",
      path: "plugins/mon-plugin",
    });
  });

  it("exige un chemin borné, sans retour à la ligne", () => {
    expect(refusal({ ...plugin, path: undefined })).toMatchObject({ field: "path" });
    expect(refusal({ ...plugin, path: " " })).toMatchObject({ field: "path" });
    expect(refusal({ ...plugin, path: "x".repeat(301) })).toMatchObject({ field: "path" });
    expect(refusal({ ...plugin, path: "a\nb" })).toMatchObject({ field: "path" });
  });

  it.each([
    "../hors",
    "plugins/../../hors",
    "a/..",
    "..",
    "/usr/lib/plugin",
    "\\\\srv\\p",
    "C:\\p",
    "~/p",
  ])("refuse un chemin qui sort du dossier des plugins ou n'est pas relatif : %s", (path) => {
    expect(refusal({ ...plugin, path })).toMatchObject({ code: "invalid", field: "path" });
  });

  it("accepte un chemin relatif sans « .. » (un nom de dossier contenant deux points reste permis)", () => {
    expect(created({ ...plugin, path: "plugins/mon..plugin/v1" }).path).toBe(
      "plugins/mon..plugin/v1",
    );
  });

  it("refuse transport, URL et commande", () => {
    expect(refusal({ ...plugin, transport: "stdio" })).toMatchObject({ field: "transport" });
    expect(refusal({ ...plugin, url: "https://x.example.com" })).toMatchObject({ field: "url" });
    expect(refusal({ ...plugin, command: "x" })).toMatchObject({ field: "command" });
  });
});

describe("navigateur", () => {
  it("est un outil unique, d'identifiant fixe, sans autre champ", () => {
    expect(created({ kind: "browser", name: "Navigateur" })).toEqual({
      id: BROWSER_TOOL_ID,
      kind: "browser",
      name: "Navigateur",
    });
  });

  it("refuse un autre identifiant et tout champ de connexion", () => {
    expect(refusal({ kind: "browser", name: "Navigateur", id: "chrome" })).toMatchObject({
      field: "id",
    });
    expect(refusal({ kind: "browser", name: "N", url: "https://x.example.com" })).toMatchObject({
      field: "url",
    });
    expect(refusal({ kind: "browser", name: "N", path: "x" })).toMatchObject({ field: "path" });
    expect(refusal({ kind: "browser", name: "N", command: "x" })).toMatchObject({
      field: "command",
    });
    expect(refusal({ kind: "browser", name: "N", transport: "http" })).toMatchObject({
      field: "transport",
    });
  });
});

describe("type d'outil", () => {
  it("doit être connu", () => {
    expect(refusal({ ...stdio, kind: "skill" as "plugin" })).toMatchObject({ field: "kind" });
  });
});

describe("aucun secret dans un outil", () => {
  it("ne garde que les champs connus, même si l'entrée en porte d'autres", () => {
    const tool = created({
      ...stdio,
      token: "ghp_secret",
      env: { GITHUB_TOKEN: "x" },
      headers: { Authorization: "Bearer x" },
    } as ToolDraft);
    expect(Object.keys(tool).every((key) => TOOL_FIELDS.includes(key as never))).toBe(true);
    expect(JSON.stringify(tool)).not.toMatch(/ghp_secret|Bearer|GITHUB_TOKEN/);
  });

  it("la liste des champs n'a aucun nom de secret", () => {
    expect(TOOL_FIELDS.join(" ")).not.toMatch(
      /token|secret|password|key|header|env|credential|auth/i,
    );
  });
});

describe("ajout à l'entreprise", () => {
  it("ajoute l'outil", () => {
    const result = addTool([], stdio);
    expect(result).toEqual({ ok: true, value: expect.objectContaining({ id: "depot-github" }) });
  });

  it("refuse un identifiant déjà pris dans l'entreprise (conflit)", () => {
    const result = addTool([created(stdio)], stdio);
    expect(result).toMatchObject({ ok: false, error: { code: "tool_exists" } });
  });

  it("refuse un deuxième navigateur", () => {
    const browser = created({ kind: "browser", name: "Navigateur" });
    expect(addTool([browser], { kind: "browser", name: "Navigateur" })).toMatchObject({
      ok: false,
      error: { code: "tool_exists" },
    });
  });

  it("borne le nombre d'outils de l'entreprise", () => {
    const full = Array.from({ length: MAX_COMPANY_TOOLS }, (_, i) =>
      created({ ...stdio, id: `outil-${i}`, name: `Outil ${i}` }),
    );
    expect(addTool(full, http)).toMatchObject({ ok: false, error: { code: "invalid" } });
  });

  it("propage les refus de validation", () => {
    expect(addTool([], { ...http, url: "http://example.com" })).toMatchObject({
      ok: false,
      error: { field: "url" },
    });
  });
});

describe("commande stdio : guillemets et programme (#117, règles du shared kernel)", () => {
  const command = (value: string) => refusal({ ...stdio, command: value });

  it.each([
    ['npx "mon serveur"', "guillemet double"],
    ["npx 'x'", "guillemet simple"],
    ["npx a\\ b", "barre oblique inverse"],
  ])("refuse %s (%s) sur le champ command", (value) => {
    expect(command(value)).toMatchObject({ code: "invalid", field: "command" });
    expect(command(value).message).toMatch(/guillemet/i);
  });

  it.each(["./serveur --x", "/usr/bin/node x.js", "../x", "-y serveur", "~/bin/x"])(
    "refuse le programme qui n'est pas un nom nu : %s",
    (value) => {
      expect(command(value)).toMatchObject({ code: "invalid", field: "command" });
      expect(command(value).message).toMatch(/nom de programme/i);
    },
  );

  it.each([
    "npx -y @modelcontextprotocol/server-github",
    "uvx mcp-server-git",
    "docker run x",
    "node",
  ])("accepte %s", (value) => {
    expect(created({ ...stdio, command: value }).command).toBe(value);
  });
});
