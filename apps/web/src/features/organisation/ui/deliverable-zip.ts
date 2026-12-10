import { Inflate } from "fflate";
import { err, ok, type Result } from "../domain/result";

/**
 * Garde contre les archives piégées (#153). Un `.docx` ou un `.xlsx` est une archive ZIP : quelques
 * Mio compressés peuvent s'étendre en plusieurs Gio (bombe de décompression) et figer ou planter
 * l'onglet. L'annuaire central PEUT MENTIR sur les tailles décompressées : elles ne sont donc qu'un
 * premier filtre. Chaque entrée est ensuite réellement décompressée en flux (fflate), sans rien
 * conserver, et comptée octet par octet ; la lecture s'arrête dès qu'un plafond (par entrée ou au
 * total) est dépassé. Les positions et tailles compressées lues sont celles que les bibliothèques de
 * conversion utilisent (annuaire central), le contrôle voit donc ce qu'elles verraient.
 */

/** Entrées maximales d'une archive acceptée. */
export const MAX_ZIP_ENTRIES = 10_000;

/** Octets décompressés maximaux (somme des entrées) d'une archive acceptée. */
export const MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;

/** Octets décompressés maximaux d'une seule entrée. */
export const MAX_ZIP_ENTRY_BYTES = 50 * 1024 * 1024;

/** Taille des tranches compressées poussées au décompresseur (borne la sortie de chaque poussée). */
const SLICE = 4096;

export type ZipProblem = "not_zip" | "too_many_entries" | "too_large";

const END_SIGNATURE = 0x06054b50;
const ENTRY_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_SIZE = 22;
const ENTRY_SIZE = 46;
const MAX_COMMENT = 0xffff;

/** Plafonds de décompression ; les valeurs par défaut sont celles de la production. */
export interface ZipLimits {
  readonly maxEntryBytes?: number;
  readonly maxTotalBytes?: number;
}

export function inspectZip(
  bytes: Uint8Array,
  limits: ZipLimits = {},
): Result<{ entries: number; uncompressedBytes: number }, ZipProblem> {
  const maxEntry = limits.maxEntryBytes ?? MAX_ZIP_ENTRY_BYTES;
  const maxTotal = limits.maxTotalBytes ?? MAX_ZIP_UNCOMPRESSED_BYTES;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  const lowest = Math.max(0, bytes.length - END_SIZE - MAX_COMMENT);
  for (let at = bytes.length - END_SIZE; at >= lowest; at -= 1) {
    if (view.getUint32(at, true) === END_SIGNATURE) {
      end = at;
      break;
    }
  }
  if (end === -1) return err("not_zip");
  const entries = view.getUint16(end + 10, true);
  const directorySize = view.getUint32(end + 12, true);
  const directoryOffset = view.getUint32(end + 16, true);
  // ZIP64 : les compteurs sont saturés, l'annuaire n'est pas lisible ici ; on refuse par prudence.
  if (entries === 0xffff || directoryOffset === 0xffffffff) return err("too_large");
  if (entries > MAX_ZIP_ENTRIES) return err("too_many_entries");
  if (directoryOffset + directorySize > end) return err("not_zip");
  let uncompressedBytes = 0;
  let at = directoryOffset;
  for (let index = 0; index < entries; index += 1) {
    if (at + ENTRY_SIZE > end || view.getUint32(at, true) !== ENTRY_SIGNATURE)
      return err("not_zip");
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const compressedSize = view.getUint32(at + 20, true);
    const declared = view.getUint32(at + 24, true);
    const localOffset = view.getUint32(at + 42, true);
    // Premier filtre : la taille annoncée, même si elle peut mentir.
    if (declared > maxEntry) return err("too_large");
    if ((flags & 1) !== 0 || (method !== 0 && method !== 8)) return err("not_zip");
    if (localOffset + 30 > end || view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
      return err("not_zip");
    }
    const start =
      localOffset +
      30 +
      view.getUint16(localOffset + 26, true) +
      view.getUint16(localOffset + 28, true);
    if (start + compressedSize > end) return err("not_zip");
    const counted = countEntry(
      bytes.subarray(start, start + compressedSize),
      method,
      compressedSize,
      maxEntry,
    );
    if (counted === "invalid") return err("not_zip");
    if (counted > maxEntry) return err("too_large");
    uncompressedBytes += counted;
    if (uncompressedBytes > maxTotal) return err("too_large");
    at +=
      ENTRY_SIZE +
      view.getUint16(at + 28, true) +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true);
  }
  return ok({ entries, uncompressedBytes });
}

/**
 * Octets réellement décompressés d'une entrée, comptés en flux sans rien garder ; s'arrête dès que le
 * plafond par entrée est dépassé (le résultat dépasse alors le plafond). `invalid` : flux abîmé.
 */
function countEntry(
  data: Uint8Array,
  method: number,
  compressedSize: number,
  max: number,
): number | "invalid" {
  if (method === 0) return compressedSize;
  let total = 0;
  let failed = false;
  const inflate = new Inflate((chunk) => {
    total += chunk.length;
  });
  try {
    for (let at = 0; at < data.length && total <= max; at += SLICE) {
      inflate.push(data.subarray(at, at + SLICE), at + SLICE >= data.length);
    }
  } catch {
    failed = true;
  }
  return failed ? "invalid" : total;
}
