import { describe, expect, it } from "vitest";
import { HttpOrganisationApi, type FetchLike } from "./http-organisation-api";

const room = { slot: { x: 1, y: 0 }, createdAt: 3 };

function api(status: number, body?: unknown) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body });
    return body === undefined ? new Response(null, { status }) : Response.json(body, { status });
  };
  return { calls, api: new HttpOrganisationApi(fetchFn) };
}

describe("HttpOrganisationApi : salle de pause (#250)", () => {
  it("lit la salle, ou son absence", async () => {
    const present = api(200, { breakRoom: room });
    expect(await present.api.getBreakRoom()).toEqual({ ok: true, value: room });
    expect(present.calls[0]).toMatchObject({ url: "/api/break-room", method: "GET" });
    expect(await api(200, { breakRoom: null }).api.getBreakRoom()).toEqual({
      ok: true,
      value: null,
    });
  });

  it("est « indisponible » sur une réponse de mauvaise forme", async () => {
    for (const body of [{}, { breakRoom: { slot: { x: 99, y: 0 }, createdAt: 1 } }, null]) {
      expect(await api(200, body).api.getBreakRoom()).toEqual({
        ok: false,
        error: { kind: "unavailable" },
      });
    }
  });

  it("ajoute à l'emplacement choisi, supprime, et transmet un refus", async () => {
    const added = api(201, { breakRoom: room });
    expect(await added.api.addBreakRoom(room.slot)).toEqual({ ok: true, value: room });
    expect(added.calls[0]).toEqual({
      url: "/api/break-room",
      method: "POST",
      body: JSON.stringify({ slot: room.slot }),
    });
    const removed = api(204);
    expect((await removed.api.removeBreakRoom()).ok).toBe(true);
    expect(removed.calls[0]).toMatchObject({ url: "/api/break-room", method: "DELETE" });
    const refused = api(409, { error: { code: "break_room_exists", message: "Déjà là." } });
    expect(await refused.api.addBreakRoom(room.slot)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "break_room_exists" },
    });
  });
});
