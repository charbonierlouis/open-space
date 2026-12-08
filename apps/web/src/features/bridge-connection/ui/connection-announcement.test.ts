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
    ).toBe("Code refusé");
    expect(
      connectionAnnouncement(
        "connecting",
        state({ status: "rejected", rejection: "protocol_mismatch" }),
      ),
    ).toBe("Cette page n'est plus à jour");
    expect(connectionAnnouncement("connecting", state({ status: "rejected" }))).toBe(
      "Connexion refusée par l'assistant",
    );
  });

  it("annonce qu'une mise à jour de l'assistant est nécessaire", () => {
    expect(connectionAnnouncement("connecting", state({ status: "update_required" }))).toBe(
      "Mise à jour de l'assistant nécessaire",
    );
  });

  it("annonce le redémarrage après une mise à jour", () => {
    expect(
      connectionAnnouncement(
        "update_required",
        state({ status: "disconnected", update: { phase: "installing", requestId: "r" } }),
      ),
    ).toBe("Redémarrage de l'assistant…");
  });

  it("annonce le refus d'un code d'appairage et le trop grand nombre d'essais", () => {
    expect(
      connectionAnnouncement(
        "connecting",
        state({ status: "rejected", rejection: "invalid_code" }),
      ),
    ).toBe("Code refusé");
    expect(
      connectionAnnouncement(
        "connecting",
        state({ status: "rejected", rejection: "too_many_attempts" }),
      ),
    ).toBe("Trop d'essais");
  });

  it("annonce une liaison perdue pendant l'appairage", () => {
    expect(
      connectionAnnouncement(
        "connecting",
        state({ status: "rejected", rejection: "pairing_interrupted" }),
      ),
    ).toBe("Liaison perdue : code à recopier");
  });

  it("n'emploie aucun mot technique dans les annonces vocales", () => {
    const statuses = ["idle", "connecting", "connected", "disconnected", "rejected"] as const;
    const reasons = ["invalid_token", "protocol_mismatch", "handshake_timeout", null] as const;
    for (const status of statuses) {
      for (const rejection of reasons) {
        const text = connectionAnnouncement("connecting", state({ status, rejection }));
        if (text) expect(text).not.toMatch(/\b(token|bridge|port|appairage|protocole)\b/i);
      }
    }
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
    const retry = trackAnnouncement(at("rejected", "Code refusé"), state({ status: "connecting" }));
    expect(retry).toEqual(at("connecting", ""));
    expect(trackAnnouncement(retry, rejected)).toEqual(at("rejected", "Code refusé"));
  });

  it("ne vide pas le texte pendant les reconnexions automatiques (pas de ré-annonce en boucle)", () => {
    const lost = at("disconnected", "Ordinateur non relié");
    const retry = trackAnnouncement(lost, state({ status: "connecting" }));
    expect(retry).toEqual(at("connecting", "Ordinateur non relié"));
    expect(trackAnnouncement(retry, state({ status: "disconnected" }))).toEqual(lost);
  });
});
