import { describe, expect, it } from "vitest";
import { INITIAL_BRIDGE_STATE, type BridgeState } from "../domain/connection-state";
import { connectionAnnouncement, trackAnnouncement } from "./connection-announcement";

const state = (patch: Partial<BridgeState>): BridgeState => ({ ...INITIAL_BRIDGE_STATE, ...patch });

describe("connectionAnnouncement (annonce vocale des changements d'état)", () => {
  it("annonce « Ordinateur relié » à la connexion", () => {
    expect(connectionAnnouncement("connecting", state({ status: "connected" }))).toBe(
      "Ordinateur relié",
    );
  });

  it("annonce « Ordinateur non relié » à la perte de connexion ou à la déconnexion voulue", () => {
    expect(connectionAnnouncement("connected", state({ status: "disconnected" }))).toBe(
      "Ordinateur non relié",
    );
    expect(connectionAnnouncement("connected", state({ status: "idle" }))).toBe(
      "Ordinateur non relié",
    );
  });

  it("annonce le refus d'appairage avec sa raison", () => {
    expect(
      connectionAnnouncement(
        "connecting",
        state({ status: "rejected", rejection: "invalid_token" }),
      ),
    ).toBe("Token invalide");
    expect(
      connectionAnnouncement(
        "connecting",
        state({ status: "rejected", rejection: "protocol_mismatch" }),
      ),
    ).toBe("Versions incompatibles");
    expect(connectionAnnouncement("connecting", state({ status: "rejected" }))).toBe(
      "Appairage refusé",
    );
  });

  it("n'annonce rien sans changement de statut", () => {
    expect(connectionAnnouncement("connected", state({ status: "connected" }))).toBeNull();
  });

  it("n'annonce pas les tentatives de connexion (reconnexions automatiques répétées)", () => {
    expect(connectionAnnouncement("disconnected", state({ status: "connecting" }))).toBeNull();
  });
});

describe("trackAnnouncement (texte de la région aria-live)", () => {
  const at = (status: BridgeState["status"], text = "") => ({ status, text });
  const rejected = state({ status: "rejected", rejection: "invalid_token" });

  it("garde le texte quand le statut ne change pas", () => {
    expect(
      trackAnnouncement(at("connected", "Ordinateur relié"), state({ status: "connected" })),
    ).toEqual(at("connected", "Ordinateur relié"));
  });

  it("annonce le nouveau statut", () => {
    expect(trackAnnouncement(at("connecting"), state({ status: "connected" }))).toEqual(
      at("connected", "Ordinateur relié"),
    );
  });

  it("vide le texte d'un refus quand une nouvelle tentative démarre, pour réannoncer un second refus identique", () => {
    const retry = trackAnnouncement(
      at("rejected", "Token invalide"),
      state({ status: "connecting" }),
    );
    expect(retry).toEqual(at("connecting", ""));
    expect(trackAnnouncement(retry, rejected)).toEqual(at("rejected", "Token invalide"));
  });

  it("ne vide pas le texte pendant les reconnexions automatiques (pas de ré-annonce en boucle)", () => {
    const lost = at("disconnected", "Ordinateur non relié");
    const retry = trackAnnouncement(lost, state({ status: "connecting" }));
    expect(retry).toEqual(at("connecting", "Ordinateur non relié"));
    expect(trackAnnouncement(retry, state({ status: "disconnected" }))).toEqual(lost);
  });
});
