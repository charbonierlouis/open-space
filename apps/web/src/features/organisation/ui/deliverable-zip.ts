import { err, ok, type Result } from "../domain/result";

/**
 * Garde contre les archives piégées (#153). Un `.docx` ou un `.xlsx` est une archive ZIP : quelques
 * Mio compressés peuvent s'étendre en plusieurs Gio (bombe de décompression) et figer ou planter
 * l'onglet. Avant toute conversion, on lit l'annuaire central (fin du fichier) et on refuse ce qui
 * annonce trop d'entrées ou trop d'octets décompressés. Les tailles annoncées sont celles de
 * l'archive : un annuaire qui mentirait n'est pas couvert (la borne de 10 Mio sur le fichier
 * compressé limite le reste).
 */

/** Entrées maximales d'une archive acceptée. */
export const MAX_ZIP_ENTRIES = 10_000;

/** Octets décompressés maximaux (somme des entrées) d'une archive acceptée. */
export const MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;

export type ZipProblem = "not_zip" | "too_many_entries" | "too_large";

const END_SIGNATURE = 0x06054b50;
const ENTRY_SIGNATURE = 0x02014b50;
const END_SIZE = 22;
const ENTRY_SIZE = 46;
const MAX_COMMENT = 0xffff;

export function inspectZip(
  bytes: Uint8Array,
): Result<{ entries: number; uncompressedBytes: number }, ZipProblem> {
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
    uncompressedBytes += view.getUint32(at + 24, true);
    if (uncompressedBytes > MAX_ZIP_UNCOMPRESSED_BYTES) return err("too_large");
    at +=
      ENTRY_SIZE +
      view.getUint16(at + 28, true) +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true);
  }
  return ok({ entries, uncompressedBytes });
}
