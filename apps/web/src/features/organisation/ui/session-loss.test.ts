import { describe, expect, it, vi } from "vitest";
import type { RecoveredLoad } from "./session-recovery";
import { err, ok } from "../domain/result";
import { companyReducer } from "./company-state";
import {
  backgroundRecoveryAction,
  createSessionLossHandler,
  isSessionRestored,
  SessionLossSignal,
  SessionRestoredSignal,
} from "./session-loss";

const company = {
  id: "c1",
  name: "Studio",
  claimedLegacy: false,
  ceoAutoAssign: false,
  maxConcurrentAgents: 3,
};

describe("SessionLossSignal", () => {
  it("prévient les abonnés, jusqu'à désabonnement", () => {
    const signal = new SessionLossSignal();
    const listener = vi.fn();
    const unsubscribe = signal.subscribe(listener);
    signal.notify();
    unsubscribe();
    signal.notify();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("createSessionLossHandler", () => {
  it("fusionne les 401 simultanés en une seule reprise, puis en accepte une nouvelle", async () => {
    let release!: () => void;
    const recover = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    const handle = createSessionLossHandler(recover);
    handle();
    handle();
    handle();
    expect(recover).toHaveBeenCalledTimes(1);
    release();
    await Promise.resolve();
    await Promise.resolve();
    handle();
    expect(recover).toHaveBeenCalledTimes(2);
  });

  it("autorise une nouvelle reprise même si la précédente a échoué", async () => {
    const recover = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue(undefined);
    const handle = createSessionLossHandler(recover);
    handle();
    await new Promise((resolve) => setTimeout(resolve, 0));
    handle();
    expect(recover).toHaveBeenCalledTimes(2);
  });
});

describe("backgroundRecoveryAction : reprise après un 401 sur une autre route", () => {
  it("redirection vers la connexion : l'état devient « signed-out »", () => {
    const action = backgroundRecoveryAction({ kind: "redirect" });
    expect(companyReducer({ status: "ready", company, welcome: null }, action!).status).toBe(
      "signed-out",
    );
  });

  it("session invalide : message et déconnexion", () => {
    expect(backgroundRecoveryAction({ kind: "session-invalid" })).toEqual({
      type: "session-invalid",
    });
  });

  it("session retrouvée ou API indisponible : rien ne change (pas d'écran de chargement)", () => {
    const loaded: RecoveredLoad = { kind: "done", result: ok({ company, welcome: "created" }) };
    const unavailable: RecoveredLoad = { kind: "done", result: err({ kind: "unavailable" }) };
    expect(backgroundRecoveryAction(loaded)).toBeNull();
    expect(backgroundRecoveryAction(unavailable)).toBeNull();
  });
});

describe("session rétablie après un 401 en arrière-plan", () => {
  it("seule une entreprise rechargée avec succès compte comme session rétablie", () => {
    const loaded: RecoveredLoad = { kind: "done", result: ok({ company, welcome: "created" }) };
    const unavailable: RecoveredLoad = { kind: "done", result: err({ kind: "unavailable" }) };
    expect(isSessionRestored(loaded)).toBe(true);
    expect(isSessionRestored(unavailable)).toBe(false);
    expect(isSessionRestored({ kind: "redirect" })).toBe(false);
    expect(isSessionRestored({ kind: "session-invalid" })).toBe(false);
  });

  it("le signal prévient les abonnés (rechargement de l'organisation), jusqu'à désabonnement", () => {
    const signal = new SessionRestoredSignal();
    const reload = vi.fn();
    const unsubscribe = signal.subscribe(reload);
    signal.notify();
    unsubscribe();
    signal.notify();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
