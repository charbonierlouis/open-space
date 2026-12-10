import { describe, expect, it } from "vitest";
import { JSON_NODE_CHILD_LIMIT, describeJson, parseJsonDocument } from "./deliverable-json-tree";

describe("parseJsonDocument", () => {
  it("JSON valide : la valeur ; sinon un échec, sans lever", () => {
    expect(parseJsonDocument('{"a":[1,2]}')).toEqual({ ok: true, value: { a: [1, 2] } });
    expect(parseJsonDocument("{pas du json")).toEqual({ ok: false });
    expect(parseJsonDocument("")).toEqual({ ok: false });
  });

  it("une clé __proto__ reste une donnée : le prototype n'est pas touché", () => {
    const parsed = parseJsonDocument('{"__proto__": {"x": 1}}');
    expect(parsed.ok).toBe(true);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe("describeJson : un nœud de l'arbre", () => {
  it("objet : résumé, clés dans l'ordre du fichier", () => {
    expect(describeJson({ b: 1, a: "x" })).toEqual({
      kind: "object",
      summary: "2 clés",
      entries: [
        { key: "b", value: 1 },
        { key: "a", value: "x" },
      ],
      hidden: 0,
    });
    expect(describeJson({ a: 1 })).toMatchObject({ summary: "1 clé" });
    expect(describeJson({})).toMatchObject({ kind: "object", summary: "vide", entries: [] });
  });

  it("tableau : résumé et indices", () => {
    expect(describeJson(["x", 2])).toEqual({
      kind: "array",
      summary: "2 éléments",
      entries: [
        { key: "0", value: "x" },
        { key: "1", value: 2 },
      ],
      hidden: 0,
    });
    expect(describeJson([1])).toMatchObject({ summary: "1 élément" });
    expect(describeJson([])).toMatchObject({ kind: "array", summary: "vide" });
  });

  it("valeurs simples : texte tel qu'en JSON", () => {
    expect(describeJson("a\"b")).toEqual({ kind: "string", text: '"a\\"b"' });
    expect(describeJson(12.5)).toEqual({ kind: "number", text: "12.5" });
    expect(describeJson(true)).toEqual({ kind: "boolean", text: "true" });
    expect(describeJson(null)).toEqual({ kind: "null", text: "null" });
  });

  it("une longue chaîne est abrégée", () => {
    const node = describeJson("x".repeat(1000));
    expect(node.kind === "string" && node.text.length).toBeLessThan(400);
    expect(node.kind === "string" && node.text.endsWith('…"')).toBe(true);
  });

  it("un grand tableau n'affiche que les premiers éléments et compte le reste", () => {
    const node = describeJson(Array.from({ length: JSON_NODE_CHILD_LIMIT + 25 }, (_, i) => i));
    expect(node.kind === "array" && node.entries).toHaveLength(JSON_NODE_CHILD_LIMIT);
    expect(node).toMatchObject({ hidden: 25, summary: `${JSON_NODE_CHILD_LIMIT + 25} éléments` });
  });
});
