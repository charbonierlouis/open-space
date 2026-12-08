import { describe, expect, it } from "vitest";
import { beginUpdate } from "../domain/bridge-update";
import { INITIAL_BRIDGE_STATE, type BridgeState } from "../domain/connection-state";
import type { BridgeUpdatePort } from "./ports";
import { RequestBridgeUpdate } from "./request-bridge-update";

const maintenanceState = (update: BridgeState["update"] = { phase: "idle" }): BridgeState => ({
  ...INITIAL_BRIDGE_STATE,
  status: "update_required",
  updateCause: "protocol",
  maintenance: true,
  launchMode: "desktop",
  negotiatedProtocolVersion: null,
  update,
});

class FakePort implements BridgeUpdatePort {
  state: BridgeState;
  requests: { requestId: string; force: boolean }[] = [];
  accepts = true;
  constructor(state: BridgeState) {
    this.state = state;
  }
  requestUpdate(requestId: string, force: boolean): boolean {
    if (!this.accepts) return false;
    this.requests.push({ requestId, force });
    this.state = { ...this.state, update: beginUpdate(requestId) };
    return true;
  }
}

const ids = () => {
  let n = 0;
  return () => `req-${++n}`;
};

describe("RequestBridgeUpdate", () => {
  it("envoie la demande sans force", () => {
    const port = new FakePort(maintenanceState());
    expect(new RequestBridgeUpdate(port, ids()).execute()).toBe(true);
    expect(port.requests).toEqual([{ requestId: "req-1", force: false }]);
  });

  it("busy : rien de plus tant que l'utilisateur n'a pas confirmé", () => {
    const port = new FakePort(
      maintenanceState({ phase: "busy", requestId: "req-1", runningAgents: 3 }),
    );
    const update = new RequestBridgeUpdate(port, ids());
    expect(update.confirmation()).toEqual({ runningAgents: 3 });
    expect(port.requests).toEqual([]);
  });

  it("confirmation après busy : renvoie la demande avec force", () => {
    const port = new FakePort(
      maintenanceState({ phase: "busy", requestId: "req-1", runningAgents: 3 }),
    );
    expect(new RequestBridgeUpdate(port, ids()).confirm()).toBe(true);
    expect(port.requests).toEqual([{ requestId: "req-1", force: true }]);
  });

  it("confirm sans busy : ne force rien", () => {
    const port = new FakePort(maintenanceState());
    expect(new RequestBridgeUpdate(port, ids()).confirm()).toBe(false);
    expect(port.requests).toEqual([]);
  });

  it("pas de seconde demande pendant l'installation", () => {
    const port = new FakePort(
      maintenanceState({ phase: "installing", requestId: "x", version: "1.2.0" }),
    );
    expect(new RequestBridgeUpdate(port, ids()).execute()).toBe(false);
    expect(port.requests).toEqual([]);
  });

  it("peut redemander après unsupported ou failed", () => {
    for (const phase of ["unsupported", "failed", "up_to_date"] as const) {
      const port = new FakePort(maintenanceState({ phase, requestId: "x" }));
      expect(new RequestBridgeUpdate(port, ids()).execute()).toBe(true);
    }
  });

  it("n'envoie jamais bridge.update si la version négociée est < 13 (hors maintenance)", () => {
    const port = new FakePort({
      ...maintenanceState(),
      updateCause: "security_minimum",
      maintenance: true,
      negotiatedProtocolVersion: 12,
    });
    expect(new RequestBridgeUpdate(port, ids()).execute()).toBe(false);
    expect(port.requests).toEqual([]);
  });

  it("false si la connexion refuse l'envoi", () => {
    const port = new FakePort(maintenanceState());
    port.accepts = false;
    expect(new RequestBridgeUpdate(port, ids()).execute()).toBe(false);
  });
});
