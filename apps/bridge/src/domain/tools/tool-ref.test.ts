import { describe, expect, it } from "vitest";
import { validateToolRef, type ToolRef } from "./tool-ref";

const plugin = (
  path: string,
  over: Partial<Extract<ToolRef, { kind: "plugin" }>> = {},
): ToolRef => ({
  kind: "plugin",
  id: "mon-plugin",
  name: "P",
  path,
  ...over,
});

function refused(ref: ToolRef): string {
  const result = validateToolRef(ref);
  if (result.ok) throw new Error("référence acceptée à tort");
  return result.message;
}

describe("validateToolRef — identifiant et nom", () => {
  it.each(["Slack", "a_b", "-a", "a--b", "", "x".repeat(41)])("refuse l'identifiant %j", (id) => {
    expect(refused(plugin("a", { id }))).toMatch(/identifiant/i);
  });

  it("réserve « browser » au navigateur", () => {
    expect(refused(plugin("a", { id: "browser" }))).toMatch(/réservé/i);
    expect(validateToolRef({ kind: "browser", id: "browser", name: "Nav" })).toMatchObject({
      ok: true,
      tool: { kind: "browser" },
    });
  });

  it("refuse un nom vide, trop long ou avec un caractère de contrôle ; le nom est rogné", () => {
    expect(refused(plugin("a", { name: "   " }))).toMatch(/nom/i);
    expect(refused(plugin("a", { name: "a".repeat(81) }))).toMatch(/nom/i);
    expect(refused(plugin("a", { name: "a\u001b[31mb" }))).toMatch(/nom/i);
    expect(validateToolRef(plugin("a", { name: "  Nom  " }))).toMatchObject({
      tool: { name: "Nom" },
    });
  });
});

describe("validateToolRef — plugin", () => {
  it("découpe le chemin relatif en segments", () => {
    expect(validateToolRef(plugin("acme//outils/./v1"))).toEqual({
      ok: true,
      tool: { kind: "plugin", id: "mon-plugin", name: "P", segments: ["acme", "outils", "v1"] },
    });
  });

  it.each(["/etc", "\\etc", "C:\\x", "../x", "a/../../x", "a\\..\\x", "", "  ", ".", "a\u0000b"])(
    "refuse le chemin %j",
    (path) => {
      expect(refused(plugin(path))).toMatch(/chemin/i);
    },
  );
});
