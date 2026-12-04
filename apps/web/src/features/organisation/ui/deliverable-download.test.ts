import { describe, expect, it } from "vitest";
import { downloadBlobOptions, downloadName } from "./deliverable-download";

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

describe("downloadBlobOptions", () => {
  it("télécharge toujours en application/octet-stream : aucune URL blob: de même origine typée text/html", () => {
    expect(downloadBlobOptions({ mime: "text/html" })).toEqual({ type: "application/octet-stream" });
    expect(downloadBlobOptions({ mime: "image/svg+xml" })).toEqual({ type: "application/octet-stream" });
    expect(downloadBlobOptions({ mime: "application/pdf" })).toEqual({ type: "application/octet-stream" });
  });
});
