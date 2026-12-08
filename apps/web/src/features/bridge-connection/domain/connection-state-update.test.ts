import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { beginUpdate } from "./bridge-update";
import {
  INITIAL_BRIDGE_STATE,
  applyAttemptTimeout,
  applyClose,
  applySignal,
  canRequestUpdate,
  isRestarting,
  needsUpdateScreen,
  startConnecting,
  type BridgeState,
} from "./connection-state";
import type { ConnectionSignal } from "./signals";

const NOW = 1000;
const connecting = () => startConnecting(INITIAL_BRIDGE_STATE);
const hello = (
  over: Partial<Extract<ConnectionSignal, { type: "hello" }>> = {},
): ConnectionSignal => ({
  type: "hello",
  protocolVersion: PROTOCOL_VERSION,
  bridgeVersion: "1.0.0",
  launchMode: "desktop",
  ...over,
});
const refusal = (over: Record<string, unknown> = {}): ConnectionSignal =>
  ({
    type: "rejected",
    reason: "protocol_mismatch",
    protocolVersion: 11,
    minProtocolVersion: 10,
    outdated: "bridge",
    launchMode: "desktop",
    maintenance: true,
    ...over,
  }) as ConnectionSignal;

describe("état initial (#155)", () => {
  it("n'a ni version négociée, ni mode de lancement, ni mise à mise à jour", () => {
    expect(INITIAL_BRIDGE_STATE).toMatchObject({
      negotiatedProtocolVersion: null,
      launchMode: null,
      updateCause: null,
      outdated: null,
      maintenance: false,
      update: { phase: "idle" },
    });
  });
});

describe("bridge.hello", () => {
  it("retient la version négociée et le mode de lancement", () => {
    const state = applySignal(connecting(), hello({ protocolVersion: 12 }), NOW);
    expect(state).toMatchObject({
      status: "connected",
      negotiatedProtocolVersion: 12,
      launchMode: "desktop",
    });
  });

  it("un hello sans mode de lancement (bridge ≤ v12) le laisse inconnu", () => {
    const state = applySignal(connecting(), hello({ launchMode: undefined }), NOW);
    expect(state.launchMode).toBeNull();
  });

  it("bridge sous la version minimale imposée : mise à jour requise (sécurité), connexion gardée", () => {
    const state = applySignal(connecting(), hello({ bridgeVersion: "1.0.0" }), NOW, "1.1.0");
    expect(state).toMatchObject({
      status: "update_required",
      updateCause: "security_minimum",
      maintenance: true,
      bridgeVersion: "1.0.0",
    });
  });

  it("version égale au minimum : relié", () => {
    expect(applySignal(connecting(), hello(), NOW, "1.0.0").status).toBe("connected");
  });

  it("version illisible : refusée", () => {
    const state = applySignal(connecting(), hello({ bridgeVersion: "dev" }), NOW);
    expect(state.status).toBe("update_required");
  });

  it("une mise à jour achevée repart de zéro", () => {
    const installing = { ...connecting(), update: beginUpdate("r1") };
    expect(applySignal(installing, hello(), NOW).update).toEqual({ phase: "idle" });
  });
});

describe("refus protocol_mismatch", () => {
  it("bridge trop ancien avec session de maintenance : mise à jour requise, connexion gardée", () => {
    const state = applySignal(connecting(), refusal(), NOW);
    expect(state).toMatchObject({
      status: "update_required",
      updateCause: "protocol",
      outdated: "bridge",
      maintenance: true,
      launchMode: "desktop",
      bridgeProtocolVersion: 11,
      bridgeMinProtocolVersion: 10,
      rejection: "protocol_mismatch",
    });
  });

  it("bridge trop ancien sans maintenance : mise à jour requise, connexion terminée", () => {
    const state = applySignal(connecting(), refusal({ maintenance: undefined }), NOW);
    expect(state).toMatchObject({ status: "update_required", maintenance: false });
  });

  it("refus d'un bridge v12 sans plage : le côté est déduit des versions", () => {
    const state = applySignal(
      connecting(),
      { type: "rejected", reason: "protocol_mismatch", protocolVersion: 11 },
      NOW,
    );
    expect(state).toMatchObject({ status: "update_required", outdated: "bridge" });
  });

  it("site trop ancien : refus ordinaire, le site doit se recharger", () => {
    const state = applySignal(
      connecting(),
      refusal({ outdated: "app", protocolVersion: 20, maintenance: undefined }),
      NOW,
    );
    expect(state).toMatchObject({
      status: "connecting",
      rejection: "protocol_mismatch",
      outdated: "app",
    });
  });

  it("un autre refus ne touche pas le côté", () => {
    const state = applySignal(
      connecting(),
      { type: "rejected", reason: "invalid_token", protocolVersion: 13 },
      NOW,
    );
    expect(state.outdated).toBeNull();
  });
});

describe("fermeture et expiration", () => {
  const maintenance = (): BridgeState => applySignal(connecting(), refusal(), NOW);

  it("fermeture 4002 d'une session de maintenance : reste « update_required », sans reconnexion", () => {
    const state = applyClose(maintenance(), 4002);
    expect(state).toMatchObject({ status: "update_required", maintenance: false });
  });

  it("fermeture après « installing » : reconnexion, la mise à jour reste affichée", () => {
    const installing = {
      ...maintenance(),
      update: { phase: "installing", requestId: "r1", version: "1.2.0" } as const,
    };
    const state = applyClose(installing, 1000);
    expect(state).toMatchObject({
      status: "disconnected",
      updateCause: null,
      maintenance: false,
      rejection: null,
      update: { phase: "installing" },
    });
    expect(isRestarting(state)).toBe(true);
    expect(needsUpdateScreen(state)).toBe(true);
  });

  it.each(["checking", "downloading"] as const)(
    "fermeture pendant la mise à jour (%s) : reconnexion, pas d'état terminal",
    (phase) => {
      const inFlight = {
        ...maintenance(),
        update:
          phase === "checking"
            ? ({ phase, requestId: "r1" } as const)
            : ({ phase, requestId: "r1", percent: 10 } as const),
      };
      for (const code of [4002, 1006]) {
        expect(applyClose(inFlight, code)).toMatchObject({ status: "disconnected", attempt: 1 });
      }
    },
  );

  it("minimum de sécurité : une perte de connexion se rétablit (reconnexion)", () => {
    const secured = applySignal(connecting(), hello(), NOW, "9.0.0");
    expect(applyClose(secured, 1006).status).toBe("disconnected");
  });

  it("silence pendant une session de maintenance : reconnexion", () => {
    expect(applyAttemptTimeout(maintenance()).status).toBe("disconnected");
  });

  it("silence après un refus sans maintenance : « update_required » terminal", () => {
    const refused = applySignal(connecting(), refusal({ maintenance: undefined }), NOW);
    expect(applyAttemptTimeout(refused).status).toBe("update_required");
  });

  it("une nouvelle tentative garde la mise à jour en cours (redémarrage)", () => {
    const installing = {
      ...INITIAL_BRIDGE_STATE,
      status: "disconnected" as const,
      update: { phase: "installing", requestId: "r1" } as const,
    };
    expect(startConnecting(installing)).toMatchObject({
      status: "connecting",
      update: { phase: "installing" },
    });
    expect(isRestarting(startConnecting(installing))).toBe(true);
  });
});

describe("mise à jour : état et autorisation", () => {
  it("update_status met à jour la progression de la demande en cours", () => {
    const state = applySignal(
      { ...applySignal(connecting(), refusal(), NOW), update: beginUpdate("r1") },
      { type: "update_status", requestId: "r1", state: "busy", runningAgents: 2 },
      NOW,
    );
    expect(state.update).toEqual({ phase: "busy", requestId: "r1", runningAgents: 2 });
  });

  it("session de maintenance : la demande est permise", () => {
    expect(canRequestUpdate(applySignal(connecting(), refusal(), NOW))).toBe(true);
  });

  it("minimum de sécurité avec protocole négocié ≥ 13 : permise", () => {
    const state = applySignal(connecting(), hello({ protocolVersion: 13 }), NOW, "9.0.0");
    expect(canRequestUpdate(state)).toBe(true);
  });

  it("minimum de sécurité avec protocole négocié < 13 : jamais envoyée", () => {
    const state = applySignal(connecting(), hello({ protocolVersion: 12 }), NOW, "9.0.0");
    expect(canRequestUpdate(state)).toBe(false);
  });

  it("refus sans maintenance ou relié normalement : pas de demande", () => {
    expect(
      canRequestUpdate(applySignal(connecting(), refusal({ maintenance: undefined }), NOW)),
    ).toBe(false);
    expect(canRequestUpdate(applySignal(connecting(), hello(), NOW))).toBe(false);
  });

  it("l'écran de mise à jour ne s'affiche que si elle est requise ou en cours de redémarrage", () => {
    expect(needsUpdateScreen(applySignal(connecting(), hello(), NOW))).toBe(false);
    expect(needsUpdateScreen(applySignal(connecting(), refusal(), NOW))).toBe(true);
  });
});
