import { apiError } from "./errors";

/** Plafond du corps (64 Kio, #123) : un prompt de 20 000 caractères y tient, même à 3 octets chacun. */
export const MAX_REQUEST_BODY_BYTES = 64 * 1024;

export type JsonBody = { ok: true; value: unknown } | { ok: false; response: Response };

const tooLarge = (maxBytes: number) =>
  apiError(
    "payload_too_large",
    `Le corps de la requête dépasse ${Math.ceil(maxBytes / 1024)} Kio.`,
  );
const malformed = () => apiError("bad_request", "Corps JSON invalide.");

/**
 * Lit et décode le corps JSON : `Content-Length` d'abord, puis lecture en flux avec compteur (une
 * requête sans longueur déclarée ne peut pas dépasser le plafond non plus). `maxBytes` : plafond de la
 * route (64 Kio par défaut ; plus haut pour le brouillon de workflow d'un agent, #213).
 */
export async function readJsonBody(
  request: Request,
  maxBytes: number = MAX_REQUEST_BODY_BYTES,
): Promise<JsonBody> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) return { ok: false, response: malformed() };
    if (Number(declared) > maxBytes) return { ok: false, response: tooLarge(maxBytes) };
  }
  const bytes = await readLimited(request.body, maxBytes);
  if (bytes === null) return { ok: false, response: tooLarge(maxBytes) };
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: malformed() };
  }
}

/** Octets du flux, ou `null` dès que le plafond est dépassé (le flux est alors annulé). */
async function readLimited(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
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
