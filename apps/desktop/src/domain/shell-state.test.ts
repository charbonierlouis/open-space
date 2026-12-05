import { describe, expect, it } from "vitest";
import {
  bridgeFailed,
  bridgeListening,
  bridgeStarting,
  bridgeStopped,
  claudeSessionExpired,
  claudeSessionReconnecting,
  formatPairingCode,
  initialShellState,
  linkedPagesChanged,
  pairingCodeIssued,
  pairingLocked,
  statusOf,
} from "./shell-state";

describe("état de la coque", () => {
  it("démarre arrêté, en attente, sans page reliée", () => {
    expect(initialShellState).toMatchObject({ phase: "stopped", port: null, linkedPages: 0 });
    expect(statusOf(initialShellState)).toEqual({ kind: "waiting" });
  });

  it("le bridge qui écoute sans page reliée est « en attente »", () => {
    const state = bridgeListening(bridgeStarting(initialShellState), 4317);
    expect(state).toMatchObject({ phase: "listening", port: 4317 });
    expect(statusOf(state)).toEqual({ kind: "waiting" });
  });

  it("une page reliée donne l'état « relié », le retour à zéro redonne « en attente »", () => {
    const listening = bridgeListening(bridgeStarting(initialShellState), 4317);
    const linked = linkedPagesChanged(listening, 2);
    expect(statusOf(linked)).toEqual({ kind: "linked", pages: 2 });
    expect(statusOf(linkedPagesChanged(linked, 0))).toEqual({ kind: "waiting" });
  });

  it("une panne du bridge donne l'état « erreur » avec son message et oublie les pages", () => {
    const linked = linkedPagesChanged(bridgeListening(initialShellState, 4317), 1);
    const failed = bridgeFailed(linked, "port 4317 occupé");
    expect(statusOf(failed)).toEqual({ kind: "error", message: "port 4317 occupé" });
    expect(failed.linkedPages).toBe(0);
  });

  it("un nouveau démarrage efface l'erreur, le port, les pages et le code d'appairage", () => {
    const dirty = pairingCodeIssued(
      linkedPagesChanged(bridgeFailed(bridgeListening(initialShellState, 4317), "boum"), 3),
      { code: "ABC123", expiresAt: 10 },
    );
    expect(bridgeStarting(dirty)).toMatchObject({
      phase: "starting",
      failure: null,
      port: null,
      linkedPages: 0,
      pairing: null,
      pairingLockedUntil: null,
    });
  });

  it("l'arrêt remet tout à zéro", () => {
    const state = bridgeStopped(
      pairingCodeIssued(linkedPagesChanged(bridgeListening(initialShellState, 4317), 1), {
        code: "ABC123",
        expiresAt: 10,
      }),
    );
    expect(state).toMatchObject({ phase: "stopped", port: null, linkedPages: 0, pairing: null });
  });

  it("la session Claude expirée prend le pas sur « relié », pas sur « erreur »", () => {
    const linked = linkedPagesChanged(bridgeListening(initialShellState, 4317), 1);
    const expired = claudeSessionExpired(linked);
    expect(statusOf(expired)).toEqual({ kind: "claude-session-expired" });
    expect(statusOf(bridgeFailed(expired, "boum"))).toEqual({ kind: "error", message: "boum" });
  });

  it("la reconnexion à Claude lève l'état « session expirée »", () => {
    const expired = claudeSessionExpired(initialShellState);
    expect(statusOf(claudeSessionReconnecting(expired))).toEqual({ kind: "waiting" });
  });

  it("un nouveau code d'appairage lève le verrouillage", () => {
    const locked = pairingLocked(initialShellState, 99);
    expect(locked.pairingLockedUntil).toBe(99);
    const issued = pairingCodeIssued(locked, { code: "ABC123", expiresAt: 5 });
    expect(issued.pairingLockedUntil).toBeNull();
    expect(issued.pairing).toEqual({ code: "ABC123", expiresAt: 5 });
  });

  it("formate le code d'appairage en deux groupes de trois", () => {
    expect(formatPairingCode("ABC123")).toBe("ABC-123");
  });
});
