import { describe, expect, it } from "vitest";
import {
  IDLE_UPDATE,
  applyUpdateStatus,
  beginUpdate,
  isUpdateInFlight,
  type BridgeUpdateProgress,
} from "./bridge-update";

const status = (over: Record<string, unknown>) => ({
  requestId: "r1",
  state: "checking" as const,
  ...over,
});

describe("progression de la mise à jour", () => {
  it("part de repos", () => {
    expect(IDLE_UPDATE).toEqual({ phase: "idle" });
    expect(isUpdateInFlight(IDLE_UPDATE)).toBe(false);
  });

  it("beginUpdate : demande envoyée, en attente de réponse", () => {
    const progress = beginUpdate("r1");
    expect(progress).toEqual({ phase: "requesting", requestId: "r1" });
    expect(isUpdateInFlight(progress)).toBe(true);
  });

  it.each([
    [status({ state: "checking" }), { phase: "checking", requestId: "r1" }],
    [
      status({ state: "downloading", percent: 40 }),
      { phase: "downloading", requestId: "r1", percent: 40 },
    ],
    [status({ state: "downloading" }), { phase: "downloading", requestId: "r1", percent: 0 }],
    [
      status({ state: "installing", version: "1.2.0" }),
      { phase: "installing", requestId: "r1", version: "1.2.0" },
    ],
    [
      status({ state: "busy", runningAgents: 3 }),
      { phase: "busy", requestId: "r1", runningAgents: 3 },
    ],
    [status({ state: "up_to_date" }), { phase: "up_to_date", requestId: "r1" }],
    [status({ state: "unsupported" }), { phase: "unsupported", requestId: "r1" }],
    [status({ state: "failed" }), { phase: "failed", requestId: "r1" }],
  ] as const)("réponse %j", (response, expected) => {
    expect(applyUpdateStatus(beginUpdate("r1"), response)).toEqual(expected);
  });

  it("ignore la réponse d'une autre demande", () => {
    const before = beginUpdate("r2");
    expect(applyUpdateStatus(before, status({ state: "installing" }))).toBe(before);
  });

  it("ignore une réponse sans demande en cours", () => {
    expect(applyUpdateStatus(IDLE_UPDATE, status({ state: "installing" }))).toBe(IDLE_UPDATE);
  });

  it("busy n'est pas en cours : l'utilisateur doit confirmer", () => {
    const busy: BridgeUpdateProgress = { phase: "busy", requestId: "r1", runningAgents: 2 };
    expect(isUpdateInFlight(busy)).toBe(false);
  });

  it("checking, downloading et installing sont en cours", () => {
    for (const state of ["checking", "downloading", "installing"] as const) {
      expect(isUpdateInFlight(applyUpdateStatus(beginUpdate("r1"), status({ state })))).toBe(true);
    }
  });
});
