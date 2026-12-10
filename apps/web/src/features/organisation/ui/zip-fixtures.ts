import { deflateSync } from "fflate";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** CRC-32 d'un contenu (exigé par le format ZIP). */
function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Entrée d'une archive de test ; `declaredSize` falsifie la taille décompressée annoncée. */
export interface ZipTestEntry {
  /** Compresse l'entrée (deflate) : une archive qui annonce une taille fausse reste petite. */
  readonly compress?: boolean;
  readonly name: string;
  readonly data: string | Uint8Array;
  readonly declaredSize?: number;
}

/**
 * Archive ZIP minimale, sans compression (méthode « stored »), pour les tests : assez pour un
 * `.docx` ou un `.xlsx` simple, ou pour une archive dont l'annuaire central ment sur les tailles.
 */
export function makeZip(entries: readonly ZipTestEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (view: DataView, at: number, value: number) => view.setUint16(at, value, true);
  const u32 = (view: DataView, at: number, value: number) => view.setUint32(at, value, true);
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const content = typeof entry.data === "string" ? encoder.encode(entry.data) : entry.data;
    const data = entry.compress ? deflateSync(content) : content;
    const crc = crc32(content);
    const size = entry.declaredSize ?? content.length;
    const method = entry.compress ? 8 : 0;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    u32(lv, 0, 0x04034b50);
    u16(lv, 4, 20);
    u16(lv, 8, method);
    u32(lv, 14, crc);
    u32(lv, 18, data.length);
    u32(lv, 22, size);
    u16(lv, 26, name.length);
    local.set(name, 30);
    const header = new Uint8Array(46 + name.length);
    const hv = new DataView(header.buffer);
    u32(hv, 0, 0x02014b50);
    u16(hv, 4, 20);
    u16(hv, 6, 20);
    u16(hv, 10, method);
    u32(hv, 16, crc);
    u32(hv, 20, data.length);
    u32(hv, 24, size);
    u16(hv, 28, name.length);
    u32(hv, 42, offset);
    header.set(name, 46);
    chunks.push(local, data);
    central.push(header);
    offset += local.length + data.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  u32(ev, 0, 0x06054b50);
  u16(ev, 8, entries.length);
  u16(ev, 10, entries.length);
  u32(ev, 12, centralSize);
  u32(ev, 16, offset);
  const parts = [...chunks, ...central, end];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
