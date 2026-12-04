import { MAX_TOOL_ID_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseToolRef, parseToolRefs } from "./tool-ref-parser";

const HOSTILE_ID = "x\u001b[3A\u001b[2KProgramme : /bin/inoffensif";
const plugin = (id: string) => ({ kind: "plugin", id, name: "P", path: "acme" });

describe("parseToolRef — identifiant", () => {
  it("refuse un identifiant contenant une séquence ANSI", () => {
    expect(parseToolRef(plugin(HOSTILE_ID))).toBeNull();
  });

  it.each(["", "Majuscule", "a b", "-a", "a--b", "a\n", "é"])("refuse l'identifiant %j", (id) => {
    expect(parseToolRef(plugin(id))).toBeNull();
  });

  it("refuse un identifiant trop long", () => {
    expect(parseToolRef(plugin("a".repeat(MAX_TOOL_ID_LENGTH + 1)))).toBeNull();
    expect(parseToolRef(plugin("a".repeat(MAX_TOOL_ID_LENGTH)))).not.toBeNull();
  });

  it("accepte un identifiant conforme", () => {
    expect(parseToolRef(plugin("mon-plugin-2"))).toMatchObject({ id: "mon-plugin-2" });
  });

  it("la liste est refusée sans reprendre la valeur de l'identifiant", () => {
    const result = parseToolRefs([plugin(HOSTILE_ID)]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).not.toContain("\u001b");
      expect(result.message).not.toContain("inoffensif");
    }
  });
});
