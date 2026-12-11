import { CEO_CHAT_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { ceoChatAvailability, isCommandAllowedAt, supportsCeoChat } from "./command-policy";

describe("supportsCeoChat (#126)", () => {
  it("exige la version négociée du protocole v17", () => {
    expect(CEO_CHAT_PROTOCOL_VERSION).toBe(17);
    expect(supportsCeoChat(17)).toBe(true);
    expect(supportsCeoChat(18)).toBe(true);
    expect(supportsCeoChat(16)).toBe(false);
    expect(supportsCeoChat(12)).toBe(false);
    expect(supportsCeoChat(null)).toBe(false);
  });
});

describe("isCommandAllowedAt : discussion avec le CEO (#126)", () => {
  it.each(["ceo.message", "ceo.chat_cancel"])("%s n'est envoyée qu'à partir de la v17", (type) => {
    expect(isCommandAllowedAt(type, 16)).toBe(false);
    expect(isCommandAllowedAt(type, null)).toBe(false);
    expect(isCommandAllowedAt(type, 17)).toBe(true);
  });

  it("la décision du CEO (#88) ne change pas", () => {
    expect(isCommandAllowedAt("ceo.decide", 12)).toBe(true);
  });
});

describe("ceoChatAvailability : le CEO est-il joignable ?", () => {
  it("relié en v17 : disponible", () => {
    expect(ceoChatAvailability({ status: "connected", negotiatedProtocolVersion: 17 })).toBe(
      "available",
    );
  });

  it("relié mais assistant trop ancien : à mettre à jour", () => {
    expect(ceoChatAvailability({ status: "connected", negotiatedProtocolVersion: 16 })).toBe(
      "outdated",
    );
  });

  it.each(["idle", "connecting", "disconnected", "rejected", "update_required"])(
    "%s : ordinateur non relié",
    (status) => {
      expect(ceoChatAvailability({ status, negotiatedProtocolVersion: 17 })).toBe("offline");
    },
  );
});
