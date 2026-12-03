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
