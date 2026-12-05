import { describe, expect, it } from "vitest";
import { CSV_PREVIEW_ROWS, parseCsv } from "./deliverable-csv";

describe("parseCsv", () => {
  it("sépare l'en-tête et les lignes", () => {
    expect(parseCsv("nom,age\nAda,36\nLinus,54")).toEqual({
      header: ["nom", "age"],
      rows: [
        ["Ada", "36"],
        ["Linus", "54"],
      ],
      totalRows: 2,
      truncated: false,
    });
  });

  it("gère les guillemets, les guillemets doublés et les retours à la ligne dans une cellule", () => {
    const table = parseCsv('a,b\n"x, y","il dit ""oui"""\n"ligne 1\nligne 2",z');
    expect(table.rows).toEqual([
      ["x, y", 'il dit "oui"'],
      ["ligne 1\nligne 2", "z"],
    ]);
  });

  it("accepte CRLF, une marque BOM et une dernière ligne sans retour", () => {
    expect(parseCsv("﻿a,b\r\n1,2\r\n3,4").rows).toEqual([
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("devine le point-virgule et la tabulation", () => {
    expect(parseCsv("a;b\n1;2").header).toEqual(["a", "b"]);
    expect(parseCsv("a\tb\n1\t2").header).toEqual(["a", "b"]);
  });

  it("complète les lignes trop courtes pour garder un tableau rectangulaire", () => {
    expect(parseCsv("a,b,c\n1\n1,2,3,4")).toMatchObject({
      header: ["a", "b", "c", ""],
      rows: [
        ["1", "", "", ""],
        ["1", "2", "3", "4"],
      ],
    });
  });

  it(`n'affiche que les ${CSV_PREVIEW_ROWS} premières lignes et dit le total`, () => {
    const lines = ["n", ...Array.from({ length: 1200 }, (_, i) => String(i))];
    const table = parseCsv(lines.join("\n"));
    expect(table.rows).toHaveLength(CSV_PREVIEW_ROWS);
    expect(table.rows[0]).toEqual(["0"]);
    expect(table.totalRows).toBe(1200);
    expect(table.truncated).toBe(true);
  });

  it("ignore les lignes entièrement vides", () => {
    expect(parseCsv("a,b\n\n1,2\n\n").rows).toEqual([["1", "2"]]);
  });

  it("texte vide : tableau vide", () => {
    expect(parseCsv("")).toEqual({ header: [], rows: [], totalRows: 0, truncated: false });
  });

  it("guillemet jamais refermé : ne lève pas", () => {
    expect(parseCsv('a,b\n"x,y').rows).toEqual([["x,y", ""]]);
  });
});
