import { describe, expect, it } from "vitest";
import { toolFixture } from "../../../testing/organisation-fixtures";
import { toSessionToolRef, toSessionToolRefs } from "./session-tool-ref";

describe("toSessionToolRef : outil du domaine → référence du protocole (sans secret)", () => {
  it("connecteur http : champs fermés, sans commande ni chemin", () => {
    expect(toSessionToolRef(toolFixture())).toEqual({
      kind: "connector",
      id: "docs",
      name: "Documentation",
      transport: "http",
      url: "https://docs.example.com/mcp",
    });
  });

  it("connecteur sse : garde le transport", () => {
    expect(toSessionToolRef(toolFixture({ transport: "sse" }))).toMatchObject({ transport: "sse" });
  });

  it("connecteur stdio : la commande, sans adresse", () => {
    const ref = toSessionToolRef(
      toolFixture({ transport: "stdio", url: undefined, command: "npx serveur" }),
    );
    expect(ref).toEqual({
      kind: "connector",
      id: "docs",
      name: "Documentation",
      transport: "stdio",
      command: "npx serveur",
    });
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
  });

  it("outil incomplet (connecteur sans adresse) : refusé plutôt que transmis", () => {
    expect(toSessionToolRef(toolFixture({ url: undefined }))).toBeNull();
    expect(toSessionToolRef(toolFixture({ transport: undefined }))).toBeNull();
  });

  it("toSessionToolRefs écarte les outils incomplets", () => {
    expect(
      toSessionToolRefs([toolFixture(), toolFixture({ id: "x", url: undefined })]),
    ).toHaveLength(1);
  });
});
