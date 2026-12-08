import { HEARTBEAT_TIMEOUT_MS, PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  INITIAL_BRIDGE_STATE,
  OPEN_TIMEOUT_MS,
  applyClose,
  applySignal,
  applyAttemptTimeout,
  markDisconnected,
  startConnecting,
  type BridgeState,
} from "./connection-state";
import type { ConnectionSignal } from "./signals";

const HELLO: ConnectionSignal = {
  type: "hello",
  protocolVersion: PROTOCOL_VERSION,
  bridgeVersion: "9.9.9",
};
const NOW = 123_456;

const connected = (): BridgeState => applySignal(startConnecting(INITIAL_BRIDGE_STATE), HELLO, NOW);

describe("état initial", () => {
  it("est inactif, sans information de session", () => {
    expect(INITIAL_BRIDGE_STATE).toEqual({
      status: "idle",
      bridgeVersion: null,
      lastHeartbeat: null,
      rejection: null,
      bridgeProtocolVersion: null,
      bridgeMinProtocolVersion: null,
      negotiatedProtocolVersion: null,
      launchMode: null,
      outdated: null,
      updateCause: null,
      maintenance: false,
      update: { phase: "idle" },
      attempt: 0,
      lastCloseCode: null,
    });
  });
});

describe("startConnecting", () => {
  it("passe en connecting et efface un refus précédent", () => {
    const rejected = applyClose(INITIAL_BRIDGE_STATE, 4001);
    const state = startConnecting(rejected);
    expect(state.status).toBe("connecting");
    expect(state.rejection).toBeNull();
  });
});

describe("applySignal", () => {
  it("bridge.hello -> connected avec la version, tentatives remises à zéro", () => {
    const attempts = markDisconnected(startConnecting(INITIAL_BRIDGE_STATE));
    const state = applySignal(startConnecting(attempts), HELLO, NOW);
    expect(state).toMatchObject({
      status: "connected",
      bridgeVersion: "9.9.9",
      bridgeProtocolVersion: PROTOCOL_VERSION,
      rejection: null,
      attempt: 0,
    });
  });

  it("heartbeat enregistre l'instant fourni", () => {
    expect(applySignal(connected(), { type: "heartbeat" }, 777).lastHeartbeat).toBe(777);
  });

  it("rejected note la raison et la version du bridge sans changer de statut", () => {
    const state = applySignal(
      startConnecting(INITIAL_BRIDGE_STATE),
      { type: "rejected", reason: "invalid_token", protocolVersion: 1 },
      NOW,
    );
    expect(state).toMatchObject({
      status: "connecting",
      rejection: "invalid_token",
      bridgeProtocolVersion: 1,
    });
  });

  it("ne modifie pas l'état d'origine", () => {
    const before = startConnecting(INITIAL_BRIDGE_STATE);
    applySignal(before, HELLO, NOW);
    expect(before.status).toBe("connecting");
  });
});

describe("applyClose", () => {
  it("4001 -> rejected invalid_token (fatal)", () => {
    expect(applyClose(connected(), 4001)).toMatchObject({
      status: "rejected",
      rejection: "invalid_token",
      lastCloseCode: 4001,
      bridgeVersion: null,
      lastHeartbeat: null,
    });
  });

  it("4002 -> rejected protocol_mismatch (fatal)", () => {
    expect(applyClose(connected(), 4002)).toMatchObject({
      status: "rejected",
      rejection: "protocol_mismatch",
    });
  });

  it("4005 -> rejected invalid_code (fatal)", () => {
    expect(applyClose(connected(), 4005)).toMatchObject({
      status: "rejected",
      rejection: "invalid_code",
      lastCloseCode: 4005,
    });
  });

  it("4006 -> rejected too_many_attempts (fatal)", () => {
    expect(applyClose(connected(), 4006)).toMatchObject({
      status: "rejected",
      rejection: "too_many_attempts",
      lastCloseCode: 4006,
    });
  });

  it.each([4003, 4004, 1006, 1000])("%i -> disconnected, la reconnexion est permise", (code) => {
    expect(applyClose(connected(), code)).toMatchObject({
      status: "disconnected",
      lastCloseCode: code,
      attempt: 1,
    });
  });

  it("bridge.rejected fatal suivi d'une fermeture 1006 -> rejected", () => {
    const state = applySignal(
      startConnecting(INITIAL_BRIDGE_STATE),
      { type: "rejected", reason: "protocol_mismatch", protocolVersion: 99, outdated: "app" },
      NOW,
    );
    expect(applyClose(state, 1006)).toMatchObject({
      status: "rejected",
      rejection: "protocol_mismatch",
      bridgeProtocolVersion: 99,
    });
  });

  it("un refus non fatal (handshake_timeout) laisse la reconnexion possible", () => {
    const state = applySignal(
      startConnecting(INITIAL_BRIDGE_STATE),
      { type: "rejected", reason: "handshake_timeout", protocolVersion: 1 },
      NOW,
    );
    expect(applyClose(state, 4003).status).toBe("disconnected");
  });
});

describe("markDisconnected", () => {
  it("efface version et dernier battement, compte une tentative de plus", () => {
    const beating = applySignal(connected(), { type: "heartbeat" }, NOW);
    const state = markDisconnected(beating);
    expect(state).toMatchObject({
      status: "disconnected",
      attempt: 1,
      bridgeVersion: null,
      lastHeartbeat: null,
    });
    expect(markDisconnected(state).attempt).toBe(2);
  });
});

describe("OPEN_TIMEOUT_MS", () => {
  it("est plus court que le délai du chien de garde (une tentative bloquée est abandonnée plus tôt)", () => {
    expect(OPEN_TIMEOUT_MS).toBeLessThan(HEARTBEAT_TIMEOUT_MS);
  });
});

describe("applyAttemptTimeout", () => {
  const rejectedSignal = (
    reason:
      | "invalid_token"
      | "protocol_mismatch"
      | "handshake_timeout"
      | "invalid_code"
      | "too_many_attempts",
  ) =>
    applySignal(
      startConnecting(INITIAL_BRIDGE_STATE),
      { type: "rejected", reason, protocolVersion: 1, outdated: "app" },
      NOW,
    );

  it.each(["invalid_token", "protocol_mismatch", "invalid_code", "too_many_attempts"] as const)(
    "refus fatal %s déjà reçu -> rejected, sans tentative de plus",
    (reason) => {
      const state = applyAttemptTimeout(rejectedSignal(reason));
      expect(state).toMatchObject({ status: "rejected", rejection: reason, attempt: 0 });
    },
  );

  it("refus fatal : oublie le code de fermeture d'une connexion précédente", () => {
    const stale = { ...rejectedSignal("invalid_token"), lastCloseCode: 1006 };
    expect(applyAttemptTimeout(stale).lastCloseCode).toBeNull();
  });

  it("refus non fatal -> disconnected (reconnexion due)", () => {
    expect(applyAttemptTimeout(rejectedSignal("handshake_timeout"))).toMatchObject({
      status: "disconnected",
      attempt: 1,
    });
  });

  it("sans refus -> disconnected, efface la session", () => {
    expect(applyAttemptTimeout(connected())).toMatchObject({
      status: "disconnected",
      attempt: 1,
      bridgeVersion: null,
    });
  });
});

describe("signal paired", () => {
  it("n'a aucun effet sur l'état (le token est affaire de la session)", () => {
    const state = startConnecting(INITIAL_BRIDGE_STATE);
    expect(applySignal(state, { type: "paired", token: "tok" }, NOW)).toEqual(state);
  });
});
