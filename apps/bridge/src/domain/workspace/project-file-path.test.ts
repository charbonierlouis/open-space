import { describe, expect, it } from "vitest";
import { MAX_DELIVERABLE_PATH_LENGTH } from "@open-space/shared/domain";
import { fileNameOf, parseProjectFilePath } from "./project-file-path";

describe("parseProjectFilePath", () => {
  it("accepte un chemin relatif simple ou imbriqué", () => {
    expect(parseProjectFilePath("plan.md")).toEqual({
      ok: true,
      path: "plan.md",
      segments: ["plan.md"],
    });
    expect(parseProjectFilePath("docs/maquette/index.html")).toEqual({
      ok: true,
      path: "docs/maquette/index.html",
      segments: ["docs", "maquette", "index.html"],
    });
  });

  it("normalise en NFC", () => {
    const decomposed = "re\u0301sume\u0301.md";
    expect(parseProjectFilePath(decomposed)).toMatchObject({ ok: true, path: "résumé.md" });
  });

  it.each([
    ["absolu POSIX", "/etc/passwd"],
    ["absolu Windows (lecteur)", "C:/Windows/win.ini"],
    ["absolu Windows (lecteur, antislash)", "C:\\Windows\\win.ini"],
    ["UNC", "//serveur/partage/x"],
    ["octet nul", "a\0b.md"],
    ["antislash", "docs\\plan.md"],
    ["remontée", "../secret.md"],
    ["remontée au milieu", "docs/../../secret.md"],
    ["remontée seule", ".."],
    ["segment courant", "./plan.md"],
    ["segment courant au milieu", "docs/./plan.md"],
    ["segment vide", "docs//plan.md"],
    ["barre finale", "docs/"],
    ["vide", ""],
    ["trop long", `${"a".repeat(MAX_DELIVERABLE_PATH_LENGTH)}x`],
  ])("refuse : %s", (_name, raw) => {
    expect(parseProjectFilePath(raw)).toEqual({ ok: false });
  });

  it("refuse ce qui n'est pas une chaîne", () => {
    expect(parseProjectFilePath(undefined)).toEqual({ ok: false });
    expect(parseProjectFilePath(12)).toEqual({ ok: false });
    expect(parseProjectFilePath({ path: "a" })).toEqual({ ok: false });
  });

  it("n'interprète pas les encodages : %2e%2e reste un nom de fichier ordinaire", () => {
    expect(parseProjectFilePath("%2e%2e/secret")).toMatchObject({
      ok: true,
      segments: ["%2e%2e", "secret"],
    });
  });

  it("accepte la longueur maximale exacte", () => {
    const path = "a".repeat(MAX_DELIVERABLE_PATH_LENGTH);
    expect(parseProjectFilePath(path)).toMatchObject({ ok: true });
  });
});

describe("fileNameOf", () => {
  it("renvoie le dernier segment", () => {
    expect(fileNameOf("docs/maquette/index.html")).toBe("index.html");
    expect(fileNameOf("plan.md")).toBe("plan.md");
  });
});
