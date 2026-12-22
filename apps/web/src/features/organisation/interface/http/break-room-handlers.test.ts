import { describe, expect, it } from "vitest";
import { createHttpWorld } from "./testing/http-world";
import * as handlers from "./handlers";

const call = (method = "GET", body?: unknown) =>
  new Request("http://localhost:3000/api/break-room", {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const EAST = { x: 1, y: 0 };

describe("/api/break-room (#250)", () => {
  it("ajoute (201), relit, refuse une seconde (409), supprime (204)", async () => {
    const world = createHttpWorld();
    await world.seedCeo();
    const { deps } = world;
    expect(await (await handlers.getBreakRoom(call(), deps)).json()).toEqual({ breakRoom: null });
    const added = await handlers.addBreakRoom(call("POST", { slot: EAST }), deps);
    expect(added.status).toBe(201);
    const { breakRoom } = await added.json();
    expect(breakRoom.slot).toEqual(EAST);
    expect(await (await handlers.getBreakRoom(call(), deps)).json()).toEqual({ breakRoom });
    const second = await handlers.addBreakRoom(call("POST", { slot: { x: 0, y: 1 } }), deps);
    expect(second.status).toBe(409);
    expect((await second.json()).error.code).toBe("break_room_exists");
    expect((await handlers.removeBreakRoom(call("DELETE"), deps)).status).toBe(204);
    expect(await (await handlers.getBreakRoom(call(), deps)).json()).toEqual({ breakRoom: null });
  });

  it("refuse un corps sans emplacement ou avec une clé en trop", async () => {
    const world = createHttpWorld();
    await world.seedCeo();
    for (const body of [{}, { slot: EAST, name: "Bar" }, { slot: { x: "1", y: 0 } }]) {
      const response = await handlers.addBreakRoom(call("POST", body), world.deps);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
    }
    expect(await (await handlers.getBreakRoom(call(), world.deps)).json()).toEqual({
      breakRoom: null,
    });
  });
});
