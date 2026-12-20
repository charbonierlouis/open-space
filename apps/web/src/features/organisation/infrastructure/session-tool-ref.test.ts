import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import { toSessionToolRef, toSessionToolRefs } from "./session-tool-ref";

describe("toSessionToolRef : outil du domaine → référence du protocole (sans secret)", () => {
  it("un connecteur hérité n'est jamais transmis (#290)", () => {
    const legacy = {
      id: "docs",
      kind: "connector",
      name: "Documentation",
      transport: "http",
      url: "https://docs.example.com/mcp",
    } as never;
    expect(toSessionToolRef(legacy)).toBeNull();
    expect(toSessionToolRefs([legacy])).toEqual([]);
  });

  it("plugin : le chemin", () => {
    const ref = toSessionToolRef({ id: "style", kind: "plugin", name: "Style", path: "p/style" });
    expect(ref).toEqual({ kind: "plugin", id: "style", name: "Style", path: "p/style" });
  });

  it("navigateur : identifiant réservé, aucun autre champ", () => {
    expect(toSessionToolRef({ id: "browser", kind: "browser", name: "Navigateur" })).toEqual({
      kind: "browser",
      id: "browser",
      name: "Navigateur",
    });
  });

  it("ne recopie aucun champ inconnu (jeton, env, headers)", () => {
    const tool = { ...toolFixture(), token: "s3cret", env: { A: "b" } } as never;
    expect(JSON.stringify(toSessionToolRef(tool))).not.toContain("s3cret");
    expect(toSessionToolRef(tool)).not.toHaveProperty("env");
    expect(toSessionToolRef(tool)).toEqual({
      kind: "plugin",
      id: "docs",
      name: "Documentation",
      path: "plugins/docs",
    });
  });

  it("outil incomplet (plugin sans chemin) : refusé plutôt que transmis", () => {
    expect(toSessionToolRef(toolFixture({ path: undefined }))).toBeNull();
  });

  it("toSessionToolRefs écarte les outils incomplets", () => {
    expect(
      toSessionToolRefs([toolFixture(), toolFixture({ id: "x", path: undefined })]),
    ).toHaveLength(1);
  });
});
