import { describe, expect, it } from "vitest";
import { downloadName } from "./deliverable-download";

describe("downloadName", () => {
  it("garde le dernier segment du chemin", () => {
    expect(downloadName("docs/plan/refonte.md")).toBe("refonte.md");
    expect(downloadName("logo.svg")).toBe("logo.svg");
  });

  it("remplace les caractères de contrôle, les guillemets et les antislash", () => {
    expect(downloadName('a"b\\c\u0000d.txt')).toBe("a_b_c_d.txt");
  });

  it("un nom vide donne « livrable »", () => {
    expect(downloadName("dossier/")).toBe("livrable");
  });
});
