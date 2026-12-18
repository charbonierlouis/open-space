import { describe, expect, it } from "vitest";
import { MAX_REQUEST_BODY_BYTES, readJsonBody } from "./read-json-body";

const post = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Request("http://localhost:3000/api/offices", {
    method: "POST",
    body,
    headers: { "content-type": "application/json", ...headers },
  });

async function failure(request: Request) {
  const result = await readJsonBody(request);
  if (result.ok) throw new Error("échec attendu");
  return { status: result.response.status, body: await result.response.json() };
}

/** Flux d'octets sans Content-Length, pour vérifier le plafond en cours de lecture. */
function stream(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    pull(controller) {
      const chunk = chunks.shift();
      if (chunk) controller.enqueue(chunk);
      else controller.close();
    },
  });
}

describe("readJsonBody", () => {
  it("fixe le plafond à 64 Kio", () => {
    expect(MAX_REQUEST_BODY_BYTES).toBe(64 * 1024);
  });

  it("lit un corps JSON", async () => {
    expect(await readJsonBody(post('{"name":"é","seats":3}'))).toEqual({
      ok: true,
      value: { name: "é", seats: 3 },
    });
  });

  it("accepte un corps d'exactement 64 Kio", async () => {
    const padding = " ".repeat(MAX_REQUEST_BODY_BYTES - 2);
    expect(await readJsonBody(post(`{}${padding}`))).toEqual({ ok: true, value: {} });
  });

  it.each(["", "{", "pas du json", "undefined"])("refuse %j (400 bad_request)", async (body) => {
    expect(await failure(post(body))).toMatchObject({
      status: 400,
      body: { error: { code: "bad_request" } },
    });
  });

  it("refuse un UTF-8 invalide (400)", async () => {
    const invalid = new Uint8Array([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]);
    expect((await failure(post(invalid))).status).toBe(400);
  });

  it("refuse dès l'en-tête Content-Length trop grand (413) sans lire le corps", async () => {
    const request = post("{}", { "content-length": String(MAX_REQUEST_BODY_BYTES + 1) });
    expect(await failure(request)).toMatchObject({
      status: 413,
      body: { error: { code: "payload_too_large" } },
    });
  });

  it("refuse un Content-Length qui n'est pas un entier (400)", async () => {
    expect((await failure(post("{}", { "content-length": "abc" }))).status).toBe(400);
  });

  it("coupe la lecture en flux dès que le plafond est dépassé (413)", async () => {
    const chunk = new Uint8Array(64 * 1024).fill(0x20);
    const request = new Request("http://localhost:3000/api/offices", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream([chunk, chunk, chunk]),
      duplex: "half",
    } as RequestInit);
    expect((await failure(request)).status).toBe(413);
  });

  it("accepte un plafond propre à la route, plus haut que le défaut (#213)", async () => {
    const big = JSON.stringify({ text: "x".repeat(MAX_REQUEST_BODY_BYTES + 100) });
    expect(await readJsonBody(post(big))).toMatchObject({ ok: false });
    expect(await readJsonBody(post(big), MAX_REQUEST_BODY_BYTES + 1000)).toMatchObject({
      ok: true,
    });
  });

  it("un plafond propre refuse au-delà, et le message nomme ce plafond", async () => {
    const result = await readJsonBody(post(JSON.stringify({ text: "x".repeat(3000) })), 2048);
    if (result.ok) throw new Error("échec attendu");
    expect(result.response.status).toBe(413);
    expect(JSON.stringify(await result.response.json())).toContain("2 Kio");
  });
});
