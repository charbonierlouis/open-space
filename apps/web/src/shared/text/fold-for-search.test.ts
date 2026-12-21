import { describe, expect, it } from "vitest";
import { foldForSearch } from "./fold-for-search";

describe("foldForSearch", () => {
  it("ignore les accents, les majuscules et les espaces autour", () => {
    expect(foldForSearch("  Éloïse DÉVELOPPEUSE ")).toBe("eloise developpeuse");
  });

  it("laisse une chaîne vide vide", () => {
    expect(foldForSearch("   ")).toBe("");
  });
});
