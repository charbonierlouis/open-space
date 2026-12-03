import { describe, expect, it } from "vitest";
import type { ToolRef } from "./tool";
import {
  INHERIT_TOOL_ACCESS,
  MAX_ACCESS_TOOLS,
  checkToolAccess,
  effectiveTools,
  ensureAccessWithin,
  explicitToolAccess,
  narrowToolAccess,
  resolveToolIds,
  withoutTool,
  type ToolAccess,
} from "./tool-access";

const tool = (id: string): ToolRef => ({
  id,
  kind: "connector",
  name: id,
  transport: "http",
  url: `https://${id}.example.com`,
});
const A = tool("a");
const B = tool("b");
const C = tool("c");
const COMPANY = [A, B, C];
const ids = (tools: readonly ToolRef[]) => tools.map((t) => t.id);

const explicit = (...toolIds: string[]): ToolAccess => ({ mode: "explicit", toolIds });

const hiredAgent = (toolAccess: ToolAccess) => ({ kind: "hired" as const, toolAccess });
const office = (toolAccess: ToolAccess) => ({ toolAccess });

describe("accès explicite : validation", () => {
  it("garde les identifiants, sans doublon, dans l'ordre", () => {
    expect(explicitToolAccess(["b", "a", "b"])).toEqual({ ok: true, value: explicit("b", "a") });
  });

  it("accepte une sélection vide : aucun outil", () => {
    expect(explicitToolAccess([])).toEqual({ ok: true, value: explicit() });
  });

  it("refuse un identifiant qui n'est pas un slug", () => {
    expect(explicitToolAccess(["A b"])).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "toolIds" },
    });
  });

  it("borne la taille de la sélection", () => {
    const many = Array.from({ length: MAX_ACCESS_TOOLS + 1 }, (_, i) => `t-${i}`);
    expect(explicitToolAccess(many)).toMatchObject({ ok: false, error: { field: "toolIds" } });
  });

  it("checkToolAccess lit les deux modes et refuse un mode inconnu", () => {
    expect(checkToolAccess({ mode: "inherit" })).toEqual({ ok: true, value: INHERIT_TOOL_ACCESS });
    expect(checkToolAccess({ mode: "explicit", toolIds: ["a"] })).toEqual({
      ok: true,
      value: explicit("a"),
    });
    expect(checkToolAccess({ mode: "explicit" })).toMatchObject({
      ok: false,
      error: { field: "toolIds" },
    });
    expect(checkToolAccess({ mode: "inherit", toolIds: ["a"] })).toMatchObject({
      ok: false,
      error: { field: "toolIds" },
    });
    expect(checkToolAccess({ mode: "all" as "inherit" })).toMatchObject({
      ok: false,
      error: { field: "mode" },
    });
  });
});

describe("héritage", () => {
  it("inherit : tous les outils du niveau supérieur", () => {
    expect(resolveToolIds(INHERIT_TOOL_ACCESS, ["a", "b", "c"])).toEqual(["a", "b", "c"]);
  });

  it("explicit : les outils choisis, dans l'ordre du niveau supérieur", () => {
    expect(resolveToolIds(explicit("c", "a"), ["a", "b", "c"])).toEqual(["a", "c"]);
  });

  it("explicit : un outil absent du niveau supérieur ne passe pas", () => {
    expect(resolveToolIds(explicit("a", "z"), ["a", "b"])).toEqual(["a"]);
  });

  it("explicit vide : aucun outil", () => {
    expect(resolveToolIds(explicit(), ["a", "b"])).toEqual([]);
  });
});

describe("inclusion : la sélection d'un niveau est incluse dans celle du niveau supérieur", () => {
  it("accepte inherit, toujours", () => {
    expect(ensureAccessWithin(INHERIT_TOOL_ACCESS, [])).toEqual({
      ok: true,
      value: INHERIT_TOOL_ACCESS,
    });
  });

  it("accepte une sélection incluse", () => {
    expect(ensureAccessWithin(explicit("a", "b"), ["a", "b", "c"])).toEqual({
      ok: true,
      value: explicit("a", "b"),
    });
  });

  it("refuse explicitement une sélection qui sort du niveau supérieur, en nommant les outils", () => {
    const result = ensureAccessWithin(explicit("a", "x", "y"), ["a", "b"]);
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "toolIds" } });
    if (result.ok) throw new Error("attendu : refus");
    expect(result.error.message).toContain("x");
    expect(result.error.message).toContain("y");
    expect(result.error.message).not.toContain("« a »");
  });
});

describe("retrait en cascade", () => {
  it("retirer un outil d'une sélection explicite le retire", () => {
    expect(withoutTool(explicit("a", "b"), "a")).toEqual(explicit("b"));
  });

  it("inherit n'est pas touché : il suit le niveau supérieur", () => {
    expect(withoutTool(INHERIT_TOOL_ACCESS, "a")).toBe(INHERIT_TOOL_ACCESS);
  });

  it("un outil absent ne change rien (même objet)", () => {
    const access = explicit("a");
    expect(withoutTool(access, "z")).toBe(access);
  });

  it("réduire l'accès d'un niveau retire des niveaux inférieurs ce qui n'est plus permis", () => {
    expect(narrowToolAccess(explicit("a", "b", "c"), ["a", "c"])).toEqual(explicit("a", "c"));
  });

  it("narrow : inherit et sélection déjà incluse inchangés", () => {
    const access = explicit("a");
    expect(narrowToolAccess(access, ["a", "b"])).toBe(access);
    expect(narrowToolAccess(INHERIT_TOOL_ACCESS, [])).toBe(INHERIT_TOOL_ACCESS);
  });

  it("retirer l'outil de l'entreprise le retire du bureau, puis de l'agent (effectifs)", () => {
    const o = office(explicit("a", "b"));
    const g = hiredAgent(explicit("a"));
    expect(ids(effectiveTools(COMPANY, o, g))).toEqual(["a"]);
    const afterRemoval = COMPANY.filter((t) => t.id !== "a");
    const o2 = office(withoutTool(o.toolAccess, "a"));
    const g2 = hiredAgent(withoutTool(g.toolAccess, "a"));
    expect(ids(effectiveTools(afterRemoval, o2, g2))).toEqual([]);
  });
});

describe("outils effectifs d'un agent : entreprise ∩ bureau ∩ agent", () => {
  it("tout en inherit : tous les outils de l'entreprise", () => {
    expect(
      ids(effectiveTools(COMPANY, office(INHERIT_TOOL_ACCESS), hiredAgent(INHERIT_TOOL_ACCESS))),
    ).toEqual(["a", "b", "c"]);
  });

  it("bureau explicite, agent inherit : la sélection du bureau", () => {
    expect(
      ids(effectiveTools(COMPANY, office(explicit("a", "b")), hiredAgent(INHERIT_TOOL_ACCESS))),
    ).toEqual(["a", "b"]);
  });

  it("bureau inherit, agent explicite : la sélection de l'agent", () => {
    expect(
      ids(effectiveTools(COMPANY, office(INHERIT_TOOL_ACCESS), hiredAgent(explicit("c")))),
    ).toEqual(["c"]);
  });

  it("intersection des trois niveaux", () => {
    expect(
      ids(effectiveTools(COMPANY, office(explicit("a", "b")), hiredAgent(explicit("b", "c")))),
    ).toEqual(["b"]);
  });

  it("une sélection d'agent hors du bureau n'ajoute rien (défense en profondeur)", () => {
    expect(
      ids(effectiveTools(COMPANY, office(explicit("a")), hiredAgent(explicit("a", "c")))),
    ).toEqual(["a"]);
  });

  it("agent sans bureau : entreprise ∩ agent", () => {
    expect(ids(effectiveTools(COMPANY, null, hiredAgent(explicit("b"))))).toEqual(["b"]);
    expect(ids(effectiveTools(COMPANY, null, hiredAgent(INHERIT_TOOL_ACCESS)))).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("renvoie les outils eux-mêmes (références), dans l'ordre de l'entreprise", () => {
    const [first] = effectiveTools(COMPANY, null, hiredAgent(explicit("b", "a")));
    expect(first).toBe(A);
  });

  it("le CEO n'a aucun outil, quoi que disent les accès", () => {
    expect(
      effectiveTools(COMPANY, office(INHERIT_TOOL_ACCESS), {
        kind: "ceo",
        toolAccess: INHERIT_TOOL_ACCESS,
      }),
    ).toEqual([]);
  });
});

describe("un outil ajouté à l'entreprise", () => {
  const D = tool("d");
  const withNew = [...COMPANY, D];

  it("arrive dans un bureau en inherit", () => {
    expect(
      ids(effectiveTools(withNew, office(INHERIT_TOOL_ACCESS), hiredAgent(INHERIT_TOOL_ACCESS))),
    ).toContain("d");
  });

  it("n'arrive pas dans un bureau en explicit", () => {
    expect(
      ids(effectiveTools(withNew, office(explicit("a", "b")), hiredAgent(INHERIT_TOOL_ACCESS))),
    ).not.toContain("d");
  });

  it("n'arrive pas chez un agent en explicit, même dans un bureau en inherit", () => {
    expect(
      ids(effectiveTools(withNew, office(INHERIT_TOOL_ACCESS), hiredAgent(explicit("a")))),
    ).not.toContain("d");
  });

  it("arrive chez un agent en inherit d'un bureau en inherit, pas d'un bureau explicit", () => {
    expect(ids(effectiveTools(withNew, null, hiredAgent(INHERIT_TOOL_ACCESS)))).toContain("d");
    expect(
      ids(effectiveTools(withNew, office(explicit("a")), hiredAgent(INHERIT_TOOL_ACCESS))),
    ).toEqual(["a"]);
  });
});
