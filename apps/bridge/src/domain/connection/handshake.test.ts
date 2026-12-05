import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { decideHandshake } from "./handshake";
import type { PairingCodeVerdict } from "./pairing-desk";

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

describe("decideHandshake : app.pair", () => {
  const pair = (
    over: Partial<{ protocolVersion: number; verdict: PairingCodeVerdict }> = {},
    calls: string[] = [],
  ) =>
    decideHandshake({
      kind: "pair",
      protocolVersion: over.protocolVersion ?? PROTOCOL_VERSION,
      redeemCode: () => {
        calls.push("redeem");
        return over.verdict ?? "paired";
      },
    });

  it("accepte un code valide : null", () => {
    expect(pair()).toBeNull();
  });

  it("une mauvaise version donne protocol_mismatch sans consommer d'essai", () => {
    const calls: string[] = [];
    expect(pair({ protocolVersion: PROTOCOL_VERSION + 1 }, calls)).toBe("protocol_mismatch");
    expect(calls).toEqual([]);
  });

  it("un code refusé donne invalid_code", () => {
    expect(pair({ verdict: "invalid_code" })).toBe("invalid_code");
  });

  it("un guichet verrouillé donne too_many_attempts", () => {
    expect(pair({ verdict: "too_many_attempts" })).toBe("too_many_attempts");
  });

  it("un code de lien valide (paired_with_link_code) authentifie la connexion", () => {
    expect(pair({ verdict: "paired_with_link_code" })).toBeNull();
  });
});
