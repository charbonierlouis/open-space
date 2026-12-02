import { apiError } from "./errors";

/** Plafond du corps (64 Kio, #123) : un prompt de 20 000 caractères y tient, même à 3 octets chacun. */
export const MAX_REQUEST_BODY_BYTES = 64 * 1024;

export type JsonBody = { ok: true; value: unknown } | { ok: false; response: Response };

const tooLarge = () => apiError("payload_too_large", "Le corps de la requête dépasse 64 Kio.");
const malformed = () => apiError("bad_request", "Corps JSON invalide.");

/**
 * Lit et décode le corps JSON : `Content-Length` d'abord, puis lecture en flux avec compteur (une
 * requête sans longueur déclarée ne peut pas dépasser le plafond non plus).
 */
export async function readJsonBody(request: Request): Promise<JsonBody> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) return { ok: false, response: malformed() };
    if (Number(declared) > MAX_REQUEST_BODY_BYTES) return { ok: false, response: tooLarge() };
  }
  const bytes = await readLimited(request.body);
  if (bytes === null) return { ok: false, response: tooLarge() };
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: malformed() };
  }
}

/** Octets du flux, ou `null` dès que le plafond est dépassé (le flux est alors annulé). */
async function readLimited(body: ReadableStream<Uint8Array> | null): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_REQUEST_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
