import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { decideHandshake } from "./handshake";

describe("decideHandshake : ordre des refus", () => {
  it("accepte un app.hello valide (version et token)", () => {
    expect(
      decideHandshake({
        kind: "hello",
        protocolVersion: PROTOCOL_VERSION,
        tokenMatches: () => true,
      }),
    ).toBeNull();
  });

  it("une commande invalide ou autre qu'app.hello donne invalid_message", () => {
    expect(decideHandshake({ kind: "other" })).toBe("invalid_message");
  });

  it("une mauvaise version donne protocol_mismatch avant même de tester le token", () => {
    let tested = false;
    const reason = decideHandshake({
      kind: "hello",
      protocolVersion: PROTOCOL_VERSION + 1,
      tokenMatches: () => {
        tested = true;
        return false;
      },
    });
    expect(reason).toBe("protocol_mismatch");
    expect(tested).toBe(false);
  });

  it("un mauvais token donne invalid_token", () => {
    expect(
      decideHandshake({
        kind: "hello",
        protocolVersion: PROTOCOL_VERSION,
        tokenMatches: () => false,
      }),
    ).toBe("invalid_token");
  });
});
