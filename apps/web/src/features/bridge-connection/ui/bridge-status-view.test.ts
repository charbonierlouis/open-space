import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { MAX_TOKEN_BYTES } from "../domain/pairing";
import { INITIAL_BRIDGE_STATE, type BridgeState } from "../domain/connection-state";
import {
  DOT,
  LABELS,
  TOKEN_HELP,
  heartbeatText,
  rejectionMessage,
  shouldShowSafariHint,
  tokenTooLongMessage,
} from "./bridge-status-view";

const state = (patch: Partial<BridgeState>): BridgeState => ({ ...INITIAL_BRIDGE_STATE, ...patch });

describe("LABELS et DOT", () => {
  it("libellés français de chaque statut", () => {
    expect(LABELS).toEqual({
      idle: "Bridge déconnecté",
      connecting: "Bridge : connexion…",
      connected: "Bridge connecté",
      disconnected: "Bridge déconnecté",
      rejected: "Bridge : appairage refusé",
    });
  });

  it("une pastille par statut", () => {
    expect(Object.keys(DOT).sort()).toEqual(Object.keys(LABELS).sort());
  });
});

describe("rejectionMessage", () => {
  it("protocol_mismatch cite les deux versions", () => {
    expect(
      rejectionMessage(state({ rejection: "protocol_mismatch", bridgeProtocolVersion: 9 })),
    ).toBe(
      `Versions incompatibles : l'app parle le protocole v${PROTOCOL_VERSION}, le bridge v9. Mettez à jour le bridge (ou l'app) puis reconnectez-vous.`,
    );
  });

  it("protocol_mismatch sans version du bridge affiche ?", () => {
    expect(rejectionMessage(state({ rejection: "protocol_mismatch" }))).toContain("le bridge v?.");
  });

  it("invalid_token", () => {
    expect(rejectionMessage(state({ rejection: "invalid_token" }))).toBe(
      "Token invalide. Recopiez le token affiché par le bridge dans son terminal, puis cliquez sur Connecter.",
    );
  });

  it("handshake_timeout", () => {
    expect(rejectionMessage(state({ rejection: "handshake_timeout" }))).toBe(
      "Le bridge n'a pas reçu l'identification à temps.",
    );
  });

  it("invalid_message", () => {
    expect(rejectionMessage(state({ rejection: "invalid_message" }))).toBe(
      "Le bridge a refusé un message illisible.",
    );
  });

  it("sans raison connue", () => {
    expect(rejectionMessage(state({ rejection: null }))).toBe("Appairage refusé par le bridge.");
  });
});

describe("heartbeatText", () => {
  it("hors connexion : aucun battement", () => {
    expect(heartbeatText(state({ status: "disconnected", lastHeartbeat: 5 }))).toBe(
      "Aucun battement reçu",
    );
  });

  it("connecté sans battement : attente du premier", () => {
    expect(heartbeatText(state({ status: "connected" }))).toBe("En attente du premier battement…");
  });

  it("connecté avec battement : heure du dernier", () => {
    expect(heartbeatText(state({ status: "connected", lastHeartbeat: 1_700_000_000_000 }))).toMatch(
      /^Dernier battement reçu à \d{2}:\d{2}:\d{2}$/,
    );
  });
});

describe("shouldShowSafariHint", () => {
  const failing = state({ status: "disconnected", attempt: 1 });

  it("vrai sous Safari, en https, après une tentative échouée", () => {
    expect(shouldShowSafariHint(failing, true, "https:")).toBe(true);
    expect(shouldShowSafariHint(state({ status: "connecting", attempt: 2 }), true, "https:")).toBe(
      true,
    );
  });

  it("faux hors Safari, hors https, sans tentative ou si le statut n'est pas en échec", () => {
    expect(shouldShowSafariHint(failing, false, "https:")).toBe(false);
    expect(shouldShowSafariHint(failing, true, "http:")).toBe(false);
    expect(shouldShowSafariHint({ ...failing, attempt: 0 }, true, "https:")).toBe(false);
    expect(shouldShowSafariHint(state({ status: "connected", attempt: 1 }), true, "https:")).toBe(
      false,
    );
    expect(shouldShowSafariHint(state({ status: "rejected", attempt: 1 }), true, "https:")).toBe(
      false,
    );
  });
});

describe("textes du champ token", () => {
  it("l'aide décrit un stockage limité à l'onglet", () => {
    expect(TOKEN_HELP).toContain("cet onglet");
    expect(TOKEN_HELP).toContain("chaque nouvel onglet");
    expect(TOKEN_HELP).not.toContain("session du navigateur");
  });

  it("l'aide prévient que sans stockage d'onglet le token est perdu au rechargement", () => {
    expect(TOKEN_HELP).toContain("stockage de l'onglet est indisponible");
    expect(TOKEN_HELP).toContain("rechargement");
  });

  it("le message de token trop long donne la limite", () => {
    expect(tokenTooLongMessage()).toContain(`${MAX_TOKEN_BYTES} octets`);
  });
});
