import { beforeEach, describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { createTestSession } from "../../../testing/organisation-session";
import { officeFixture } from "../../../testing/organisation-fixtures";
import {
  selectFreeSlots,
  selectOccupiedSlots,
  type OrganisationSession,
} from "./organisation-session";

const EAST = { x: 1, y: 0 };

describe("OrganisationSession : salle de pause (#250)", () => {
  let api: FakeOrganisationApi;
  let session: OrganisationSession;
  beforeEach(async () => {
    api = new FakeOrganisationApi({ offices: [officeFixture()] });
    session = createTestSession(api);
    await session.load();
  });

  it("rejoint l'état sans rechargement et occupe sa cellule", async () => {
    const reads = api.listOfficesCalls;
    expect((await session.addBreakRoom(EAST)).ok).toBe(true);
    expect(session.getState().breakRoom?.slot).toEqual(EAST);
    expect(selectOccupiedSlots(session.getState())).toEqual([{ x: 0, y: 0 }, EAST]);
    expect(selectFreeSlots(session.getState())).not.toContainEqual(EAST);
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("supprimée, elle quitte l'état et libère sa cellule", async () => {
    await session.addBreakRoom(EAST);
    expect((await session.removeBreakRoom()).ok).toBe(true);
    expect(session.getState().breakRoom).toBeNull();
    expect(selectFreeSlots(session.getState())).toContainEqual(EAST);
  });

  it("déjà ajoutée depuis un autre onglet : refus affichable, et l'état relu la montre", async () => {
    api.breakRoom = { slot: EAST, createdAt: 1 };
    const result = await session.addBreakRoom({ x: 0, y: 1 });
    expect(result).toMatchObject({ ok: false, error: { code: "break_room_exists" } });
    expect(session.getState().breakRoom?.slot).toEqual(EAST);
  });

  it("sans réponse, la suppression a pu aboutir : l'état est relu", async () => {
    await session.addBreakRoom(EAST);
    api.breakRoomWriteFailure = { kind: "unavailable" };
    api.breakRoom = null;
    expect((await session.removeBreakRoom()).ok).toBe(false);
    expect(session.getState().breakRoom).toBeNull();
  });

  it("sa lecture en panne ne prive ni des bureaux, ni de la salle déjà connue", async () => {
    await session.addBreakRoom(EAST);
    api.breakRoomReadFailure = { kind: "unavailable" };
    await session.refresh();
    expect(session.getState()).toMatchObject({ status: "ready", breakRoom: { slot: EAST } });
    await session.load();
    expect(session.getState()).toMatchObject({ status: "ready", breakRoom: { slot: EAST } });
  });

  it("données pas prêtes : aucun appel", async () => {
    const idle = createTestSession(api);
    expect(await idle.addBreakRoom(EAST)).toEqual({ ok: false, error: { kind: "not_ready" } });
    expect(await idle.removeBreakRoom()).toEqual({ ok: false, error: { kind: "not_ready" } });
    expect(api.breakRoom).toBeNull();
  });
});
