import { describe, expect, it } from "vitest";
import {
  BROWSER_TOOL_ID,
  MAX_COMPANY_TOOLS,
  TOOL_FIELDS,
  TOOL_KINDS,
  addTool,
  createTool,
  slugifyToolName,
  type ToolDraft,
  type ToolRef,
} from "./tool";

// Outils de l'entreprise (#116) : depuis #290 (v27), plugin local ou navigateur seulement. Les
// connecteurs MCP viennent de Claude Code (`claude-connector-draft.ts`).

const base: ToolDraft = { kind: "plugin", name: "Dépôt GitHub", path: "plugins/depot-github" };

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
    expect(created(base).id).toBe("depot-github");
  });

  it("slugifie : accents retirés, minuscules, tirets", () => {
    expect(slugifyToolName("  Été & Co : Café !! ")).toBe("ete-co-cafe");
  });

  it("garde l'identifiant fourni s'il est un slug valide", () => {
    expect(created({ ...base, id: "gh" }).id).toBe("gh");
  });

  it.each(["", "GH", "a b", "-a", "a-", "a--b", "é", "x".repeat(41)])(
    "refuse l'identifiant %j",
    (id) => {
      expect(refusal({ ...base, id })).toMatchObject({ code: "invalid", field: "id" });
    },
  );

  it("réserve le slug « browser » au navigateur : un plugin nommé « Browser » est refusé", () => {
    expect(refusal({ ...base, name: "Browser" })).toMatchObject({ code: "invalid", field: "id" });
    expect(refusal({ ...base, id: "browser" })).toMatchObject({ field: "id" });
  });

  it("refuse un nom dont le slug est vide", () => {
    expect(refusal({ ...base, name: "???" })).toMatchObject({ code: "invalid", field: "id" });
  });
});

describe("nom", () => {
  it("est rogné", () => {
    expect(created({ ...base, name: "  GitHub  " }).name).toBe("GitHub");
  });

  it.each(["", "   ", "x".repeat(81)])("refuse le nom %j", (name) => {
    expect(refusal({ ...base, name })).toMatchObject({ code: "invalid", field: "name" });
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

  it("refuse transport, URL et commande (un plugin n'a que son chemin)", () => {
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
  it("doit être connu : plugin ou navigateur", () => {
    expect(TOOL_KINDS).toEqual(["plugin", "browser"]);
    expect(refusal({ ...base, kind: "skill" as "plugin" })).toMatchObject({ field: "kind" });
  });

  it("n'accepte plus la sorte « connecteur » (les connecteurs viennent de Claude Code)", () => {
    expect(
      refusal({
        kind: "connector" as "plugin",
        name: "Docs",
        transport: "http",
        url: "https://docs.example.com/mcp",
      } as ToolDraft),
    ).toMatchObject({ field: "kind" });
  });
});

describe("aucun secret dans un outil", () => {
  it("ne garde que les champs connus, même si l'entrée en porte d'autres", () => {
    const tool = created({
      ...base,
      token: "ghp_secret",
      env: { GITHUB_TOKEN: "x" },
      headers: { Authorization: "Bearer x" },
    } as ToolDraft);
    expect(Object.keys(tool).every((key) => TOOL_FIELDS.includes(key as never))).toBe(true);
    expect(JSON.stringify(tool)).not.toMatch(/ghp_secret|Bearer|GITHUB_TOKEN/);
  });

  it("la liste des champs n'a aucun nom de secret ni champ de connecteur", () => {
    expect(TOOL_FIELDS).toEqual(["id", "kind", "name", "path"]);
    expect(TOOL_FIELDS.join(" ")).not.toMatch(
      /token|secret|password|key|header|env|credential|auth/i,
    );
  });
});

describe("ajout à l'entreprise", () => {
  it("ajoute l'outil", () => {
    const result = addTool([], base);
    expect(result).toEqual({ ok: true, value: expect.objectContaining({ id: "depot-github" }) });
  });

  it("refuse un identifiant déjà pris dans l'entreprise (conflit)", () => {
    const result = addTool([created(base)], base);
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
      created({ ...base, id: `outil-${i}`, name: `Outil ${i}`, path: `plugins/p${i}` }),
    );
    expect(addTool(full, base)).toMatchObject({ ok: false, error: { code: "invalid" } });
  });

  it("propage les refus de validation", () => {
    expect(addTool([], { ...base, path: "../hors" })).toMatchObject({
      ok: false,
      error: { field: "path" },
    });
  });
});
