import { err, ok, type Result } from "../domain/result";
import { inspectZip, type ZipLimits } from "./deliverable-zip";

/**
 * Classeur Excel (`.xlsx`) affiché en tableaux, un par feuille (#153). `read-excel-file` (publié sur
 * npm, lecture seule) est chargé à la demande (`import()`), hors du bundle initial. Il ne calcule
 * aucune formule : il ne lit que les valeurs mises en cache dans le fichier. Toute valeur devient du
 * texte brut (React l'échappe) : un lien ou une formule dans une cellule n'est jamais interprété.
 */

/** Lignes de données affichées par feuille (l'en-tête n'est pas comptée). */
export const XLSX_PREVIEW_ROWS = 500;
/** Colonnes affichées par feuille. */
export const XLSX_PREVIEW_COLUMNS = 100;
/** Feuilles affichées au plus. */
const MAX_SHEETS = 50;

export interface SheetView {
  readonly name: string;
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly totalRows: number;
  readonly truncated: boolean;
}

type Cell = string | number | boolean | Date | null | undefined;

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

function cellText(cell: Cell): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "boolean") return cell ? "Oui" : "Non";
  if (typeof cell === "number") return String(cell).replace(".", ",");
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return "";
    const iso = cell.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso.slice(0, 16).replace("T", " ");
  }
  return cell.replace(CONTROL, "");
}

const rowText = (row: readonly Cell[]): string[] =>
  row.slice(0, XLSX_PREVIEW_COLUMNS).map(cellText);

/** Vue des feuilles : la première ligne sert d'en-tête, puis les 500 premières lignes. */
export function sheetsView(
  sheets: readonly { sheet: string; data: readonly (readonly Cell[])[] }[],
): SheetView[] {
  return sheets.slice(0, MAX_SHEETS).map(({ sheet, data }) => {
    const [header = [], ...body] = data;
    return {
      name: sheet.replace(CONTROL, "") || "Feuille",
      header: rowText(header),
      rows: body.slice(0, XLSX_PREVIEW_ROWS).map(rowText),
      totalRows: body.length,
      truncated: body.length > XLSX_PREVIEW_ROWS,
    };
  });
}

const NOT_XLSX = "Ce fichier n'est pas un classeur Excel (.xlsx) valide.";
const TOO_LARGE =
  "Ce classeur est trop volumineux une fois décompressé : l'aperçu ne le convertit pas.";

/** Feuilles du classeur, ou un message d'erreur en français. */
export async function convertXlsx(
  bytes: Uint8Array,
  limits?: ZipLimits,
): Promise<Result<SheetView[], string>> {
  const zip = inspectZip(bytes, limits);
  if (!zip.ok) return err(zip.error === "not_zip" ? NOT_XLSX : TOO_LARGE);
  try {
    // Version sans Worker : un `Blob` local, la lecture ne quitte pas le navigateur.
    const { default: readExcelFile } = await import("read-excel-file/universal-single-thread");
    const sheets = await readExcelFile(new Blob([bytes.slice().buffer]));
    return ok(sheetsView(sheets));
  } catch {
    return err(NOT_XLSX);
  }
}
