import { describe, expect, it } from "vitest";
import { makeZip } from "./zip-fixtures";
import {
  XLSX_PREVIEW_COLUMNS,
  XLSX_PREVIEW_ROWS,
  convertXlsx,
  sheetsView,
} from "./deliverable-xlsx";

describe("sheetsView : un tableau par feuille (#153)", () => {
  it("la première ligne sert d'en-tête, les valeurs deviennent du texte", () => {
    const [sheet] = sheetsView([
      {
        sheet: "Ventes",
        data: [
          ["Produit", "Quantité", "Payé", "Date"],
          ["Thé", 3, true, new Date(Date.UTC(2026, 0, 15))],
          ["Café", 1.5, false, null],
        ],
      },
    ]);
    expect(sheet).toEqual({
      name: "Ventes",
      header: ["Produit", "Quantité", "Payé", "Date"],
      rows: [
        ["Thé", "3", "Oui", "2026-01-15"],
        ["Café", "1,5", "Non", ""],
      ],
      totalRows: 2,
      truncated: false,
    });
  });

  it("garde les 500 premières lignes et compte les autres", () => {
    const data = [["n"], ...Array.from({ length: XLSX_PREVIEW_ROWS + 20 }, (_, i) => [i])];
    const [sheet] = sheetsView([{ sheet: "Gros", data }]);
    expect(sheet?.rows).toHaveLength(XLSX_PREVIEW_ROWS);
    expect(sheet).toMatchObject({ totalRows: XLSX_PREVIEW_ROWS + 20, truncated: true });
  });

  it("borne le nombre de colonnes", () => {
    const wide = Array.from({ length: XLSX_PREVIEW_COLUMNS + 5 }, (_, i) => `c${i}`);
    const [sheet] = sheetsView([{ sheet: "Large", data: [wide, wide] }]);
    expect(sheet?.header).toHaveLength(XLSX_PREVIEW_COLUMNS);
    expect(sheet?.rows[0]).toHaveLength(XLSX_PREVIEW_COLUMNS);
  });

  it("une formule ou un lien dans une cellule reste du texte brut, sans caractère de contrôle", () => {
    const [sheet] = sheetsView([
      {
        sheet: "S",
        data: [["A"], ['=HYPERLINK("javascript:alert(1)","x")'], ["<a href=x>\u0000y</a>"]],
      },
    ]);
    expect(sheet?.rows).toEqual([['=HYPERLINK("javascript:alert(1)","x")'], ["<a href=x>y</a>"]]);
  });

  it("feuille vide : aucun en-tête ni ligne", () => {
    expect(sheetsView([{ sheet: "Vide", data: [] }])[0]).toMatchObject({
      header: [],
      rows: [],
      totalRows: 0,
    });
  });
});

const SHEET = (rows: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`;
const text = (ref: string, value: string) =>
  `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;

const XLSX = (rows: string) =>
  makeZip([
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      data: `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    },
    { name: "xl/worksheets/sheet1.xml", data: SHEET(rows) },
  ]);

describe("convertXlsx : bibliothèque chargée à la demande (#153)", () => {
  it("lit les feuilles d'un classeur ; une formule n'est jamais calculée (valeur en cache)", async () => {
    const rows =
      `<row r="1">${text("A1", "Poste")}${text("B1", "Montant")}</row>` +
      `<row r="2">${text("A2", "Loyer")}<c r="B2"><v>800</v></c></row>` +
      `<row r="3">${text("A3", "Total")}<c r="B3"><f>SUM(B2:B2)</f><v>800</v></c></row>`;
    const result = await convertXlsx(XLSX(rows));
    expect(result).toEqual({
      ok: true,
      value: [
        {
          name: "Budget",
          header: ["Poste", "Montant"],
          rows: [
            ["Loyer", "800"],
            ["Total", "800"],
          ],
          totalRows: 2,
          truncated: false,
        },
      ],
    });
  });

  it("pas un classeur : message d'erreur, sans lever", async () => {
    const result = await convertXlsx(new TextEncoder().encode("ce n'est pas un xlsx"));
    expect(result).toEqual({
      ok: false,
      error: "Ce fichier n'est pas un classeur Excel (.xlsx) valide.",
    });
  });

  it("archive piégée : refusée avant toute lecture", async () => {
    const zip = makeZip([{ name: "xl/workbook.xml", data: "x", declaredSize: 4_000_000_000 }]);
    const result = await convertXlsx(zip, { maxEntryBytes: 256 * 1024, maxTotalBytes: 400 * 1024 });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain("trop volumineux");
  });
});

describe("convertXlsx : annuaire qui ment (#153)", () => {
  it("un classeur qui annonce 1 Kio mais se décompresse en dizaines de Mio est refusé avant lecture", async () => {
    const zip = makeZip([
      {
        name: "xl/worksheets/sheet1.xml",
        data: new Uint8Array(300 * 1024).fill(0x20),
        compress: true,
        declaredSize: 1024,
      },
    ]);
    const result = await convertXlsx(zip, { maxEntryBytes: 256 * 1024, maxTotalBytes: 400 * 1024 });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain("trop volumineux");
  });
});
