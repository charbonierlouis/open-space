import { describe, expect, it } from "vitest";
import { INITIAL_BRIDGE_STATE, type BridgeState } from "../domain/connection-state";
import { PAIRING_TEXT, pairingCodeView } from "./pairing-code-view";

const state = (over: Partial<BridgeState>): BridgeState => ({ ...INITIAL_BRIDGE_STATE, ...over });
const view = (
  over: Partial<BridgeState>,
  context: Partial<Parameters<typeof pairingCodeView>[1]> = {},
) =>
  pairingCodeView(state(over), {
    malformed: false,
    safari: false,
    protocol: "http:",
    ...context,
  });

describe("pairingCodeView (#252)", () => {
  it("n'annonce rien avant toute saisie", () => {
    expect(view({})).toEqual({
      message: "",
      tone: "pending",
      invalidField: false,
      busy: false,
      connected: false,
      safariHint: "",
    });
  });

  it("explique un code mal formé", () => {
    expect(view({}, { malformed: true })).toMatchObject({
      message: PAIRING_TEXT.malformed,
      tone: "error",
      invalidField: true,
    });
  });

  it("annonce la liaison en cours et bloque un second envoi", () => {
    expect(view({ status: "connecting" })).toMatchObject({
      message: PAIRING_TEXT.connecting,
      tone: "pending",
      busy: true,
    });
  });

  it("annonce qu'une mise à jour est nécessaire", () => {
    expect(view({ status: "update_required" })).toMatchObject({
      message: PAIRING_TEXT.updateRequired,
    });
  });

  it("confirme la liaison", () => {
    expect(view({ status: "connected" })).toMatchObject({
      message: PAIRING_TEXT.connected,
      tone: "ok",
      connected: true,
    });
  });

  it("explique un code saisi puis refusé", () => {
    expect(view({ status: "rejected", rejection: "invalid_code" })).toMatchObject({
      message: PAIRING_TEXT.refused,
      tone: "error",
      invalidField: true,
      busy: false,
    });
  });

  it("invite à se relier à nouveau si la liaison enregistrée est refusée, sans accuser le champ", () => {
    expect(view({ status: "rejected", rejection: "invalid_token" })).toMatchObject({
      message: "Saisissez le code affiché par Open Space pour vous relier à nouveau.",
      tone: "error",
      invalidField: false,
      busy: false,
    });
  });

  it("explique trop d'essais", () => {
    expect(view({ status: "rejected", rejection: "too_many_attempts" })).toMatchObject({
      message: PAIRING_TEXT.tooManyAttempts,
      tone: "error",
    });
  });

  it("renvoie vers le téléchargement quand l'application ne répond pas", () => {
    expect(view({ status: "disconnected", attempt: 1 })).toMatchObject({
      message: PAIRING_TEXT.notRunning,
      tone: "error",
      invalidField: false,
      busy: false,
    });
  });

  it("garde ce message pendant les nouvelles tentatives", () => {
    expect(view({ status: "connecting", attempt: 2 })).toMatchObject({
      message: PAIRING_TEXT.notRunning,
      busy: false,
    });
  });

  it("confirme la liaison même si le dernier code saisi était mal formé", () => {
    expect(view({ status: "connected" }, { malformed: true })).toMatchObject({
      message: PAIRING_TEXT.connected,
      tone: "ok",
      invalidField: false,
    });
  });

  it.each(["pairing_interrupted", "handshake_timeout", "invalid_message"] as const)(
    "demande de recopier le code quand la liaison n'aboutit pas (%s)",
    (reason) => {
      expect(view({ status: "rejected", rejection: reason })).toMatchObject({
        message: PAIRING_TEXT.interrupted,
        tone: "error",
      });
    },
  );

  it("demande de recharger une page trop ancienne", () => {
    expect(
      view({ status: "rejected", rejection: "protocol_mismatch", outdated: "app" }),
    ).toMatchObject({ message: PAIRING_TEXT.reload });
  });

  it("prévient sur Safari après un échec en https", () => {
    const failing = { status: "disconnected", attempt: 1 } as const;
    expect(view(failing, { safari: true, protocol: "https:" }).safariHint).toBe(
      PAIRING_TEXT.safariHint,
    );
    expect(view(failing, { safari: true }).safariHint).toBe("");
    expect(view(failing, { protocol: "https:" }).safariHint).toBe("");
  });

  it("n'emploie aucun mot technique", () => {
    expect(Object.values(PAIRING_TEXT).join(" ")).not.toMatch(
      /\b(token|bridge|port|appairage|protocole|assistant)\b/i,
    );
  });
});
