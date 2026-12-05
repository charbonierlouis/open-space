/** Lignes de données affichées au plus (l'en-tête n'est pas comptée). */
export const CSV_PREVIEW_ROWS = 500;

export interface CsvTable {
  readonly header: readonly string[];
  /** Au plus `CSV_PREVIEW_ROWS` lignes, toutes de la largeur de l'en-tête. */
  readonly rows: readonly (readonly string[])[];
  /** Nombre de lignes de données du fichier. */
  readonly totalRows: number;
  readonly truncated: boolean;
}

const DELIMITERS = [",", ";", "\t"] as const;

/** Séparateur le plus fréquent de la première ligne (virgule par défaut). */
function detectDelimiter(text: string): string {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  let best = ",";
  let bestCount = 0;
  for (const candidate of DELIMITERS) {
    const count = firstLine.split(candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/** Lignes d'un CSV (RFC 4180 : guillemets doublés, retours à la ligne dans une cellule). */
function parseRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    cell = "";
    if (!(row.length === 1 && row[0] === "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i);
    if (quoted) {
      if (char === '"') {
        if (text.charAt(i + 1) === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text.charAt(i + 1) === "\n") i += 1;
      endRow();
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

/** Tableau d'un fichier CSV : en-tête, 500 premières lignes, total, colonnes complétées. */
export function parseCsv(source: string): CsvTable {
  const text = source.replace(/^﻿/, "");
  const [head, ...data] = parseRows(text, detectDelimiter(text));
  if (!head) return { header: [], rows: [], totalRows: 0, truncated: false };
  const kept = data.slice(0, CSV_PREVIEW_ROWS);
  const width = Math.max(head.length, ...kept.map((row) => row.length));
  const pad = (row: string[]) => [...row, ...Array.from({ length: width - row.length }, () => "")];
  return {
    header: pad(head),
    rows: kept.map(pad),
    totalRows: data.length,
    truncated: data.length > CSV_PREVIEW_ROWS,
  };
}
