import { describe, expect, it } from "vitest";
import { assessDesktopDeclarations } from "./assess-desktop-declarations";
import type { DesktopDeclaration } from "./parse-desktop-config";

const stdio = (name: string): DesktopDeclaration => ({
  name,
  transport: "stdio",
  command: "C:\\bin\\x.exe",
  args: [],
  env: {},
  url: undefined,
  headers: {},
});

describe("assessDesktopDeclarations : évaluation de toutes les entrées d'un fichier", () => {
  it("garde l'ordre et évalue chaque entrée comme assessDesktopConnector", () => {
    const result = assessDesktopDeclarations([stdio("a"), stdio("b")], ["b"]);
    expect(result.map((r) => r.importable)).toEqual([true, false]);
    expect(result[1]).toMatchObject({ reason: "already_in_claude_code" });
  });

  it("deux entrées au même nom proposé : la première est importable, la seconde est un doublon", () => {
    const result = assessDesktopDeclarations([stdio("my server"), stdio("my_server")], []);
    expect(result[0]).toMatchObject({ importable: true, proposedName: "my-server" });
    expect(result[1]).toEqual({
      importable: false,
      reason: "duplicate_name",
      proposedName: "my-server",
    });
  });

  it("un nom pris par une entrée refusée n'est pas réservé", () => {
    const refused = { ...stdio("my server"), command: "./x" };
    const result = assessDesktopDeclarations([refused, stdio("my_server")], []);
    expect(result.map((r) => r.importable)).toEqual([false, true]);
  });

  it("la comparaison ignore la casse", () => {
    const result = assessDesktopDeclarations([stdio("Abc"), stdio("abc")], []);
    expect(result[1]).toMatchObject({ reason: "duplicate_name" });
  });
});
