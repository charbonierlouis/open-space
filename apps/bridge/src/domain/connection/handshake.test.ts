import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { decideHandshake, negotiateProtocol } from "./handshake";
import type { PairingCodeVerdict } from "./pairing-desk";

/** Version qu'aucun bridge de ce build ne parle encore : une app qui l'exige le trouve trop ancien. */
const TOO_NEW = PROTOCOL_VERSION + 1;

const BRIDGE_V12 = { min: 12, max: 12 };

describe("negotiateProtocol : plage négociée", () => {
  it("versions égales : la version commune", () => {
    expect(negotiateProtocol({ protocolVersion: PROTOCOL_VERSION })).toEqual({
      ok: true,
      version: PROTOCOL_VERSION,
    });
  });

  it("app dans la plage du bridge : la plus haute version commune", () => {
    expect(
      negotiateProtocol({
        protocolVersion: MIN_PROTOCOL_VERSION,
        maxProtocolVersion: MIN_PROTOCOL_VERSION + 1,
      }),
    ).toEqual({ ok: true, version: PROTOCOL_VERSION });
  });

  it("app plus récente que le bridge : le bridge plafonne la négociation", () => {
    expect(negotiateProtocol({ protocolVersion: 12, maxProtocolVersion: 99 })).toEqual({
      ok: true,
      version: PROTOCOL_VERSION,
    });
  });

  it("max absent : plage réduite au minimum annoncé", () => {
    expect(negotiateProtocol({ protocolVersion: MIN_PROTOCOL_VERSION })).toEqual({
      ok: true,
      version: MIN_PROTOCOL_VERSION,
    });
  });

  it("hors plage, app trop récente : le bridge est trop ancien", () => {
    expect(
      negotiateProtocol({ protocolVersion: TOO_NEW, maxProtocolVersion: TOO_NEW + 1 }),
    ).toEqual({
      ok: false,
      outdated: "bridge",
    });
    expect(negotiateProtocol({ protocolVersion: PROTOCOL_VERSION + 1 })).toEqual({
      ok: false,
      outdated: "bridge",
    });
  });

  it("hors plage, app trop ancienne : l'app est trop ancienne", () => {
    expect(negotiateProtocol({ protocolVersion: 3, maxProtocolVersion: 11 })).toEqual({
      ok: false,
      outdated: "app",
    });
    expect(negotiateProtocol({ protocolVersion: MIN_PROTOCOL_VERSION - 1 })).toEqual({
      ok: false,
      outdated: "app",
    });
  });

  it("site v13 [12,13] face à un bridge v12 [12,12] : négocie 12", () => {
    expect(negotiateProtocol({ protocolVersion: 12, maxProtocolVersion: 13 }, BRIDGE_V12)).toEqual({
      ok: true,
      version: 12,
    });
  });

  it("site v12 [12,12] face à un bridge v13 [12,13] : négocie 12", () => {
    expect(negotiateProtocol({ protocolVersion: 12 }, { min: 12, max: 13 })).toEqual({
      ok: true,
      version: 12,
    });
  });

  it("bridge dont le minimum a monté : un site [12,13] est trop ancien", () => {
    expect(
      negotiateProtocol({ protocolVersion: 12, maxProtocolVersion: 13 }, { min: 14, max: 15 }),
    ).toEqual({ ok: false, outdated: "app" });
  });
});

describe("decideHandshake : ordre des refus", () => {
  const hello = (
    over: Partial<{
      protocolVersion: number;
      maxProtocolVersion: number;
      tokenMatches: () => boolean;
    }> = {},
  ) =>
    ({
      kind: "hello",
      protocolVersion: PROTOCOL_VERSION,
      tokenMatches: () => true,
      ...over,
    }) as const;

  it("accepte un app.hello valide et rend la version négociée", () => {
    expect(decideHandshake(hello())).toEqual({
      kind: "accepted",
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(
      decideHandshake(
        hello({
          protocolVersion: MIN_PROTOCOL_VERSION,
          maxProtocolVersion: MIN_PROTOCOL_VERSION + 1,
        }),
      ),
    ).toEqual({ kind: "accepted", protocolVersion: PROTOCOL_VERSION });
    expect(decideHandshake(hello({ protocolVersion: MIN_PROTOCOL_VERSION }))).toEqual({
      kind: "accepted",
      protocolVersion: MIN_PROTOCOL_VERSION,
    });
  });

  it("une commande invalide ou autre qu'app.hello donne invalid_message", () => {
    expect(decideHandshake({ kind: "other" })).toEqual({
      kind: "rejected",
      reason: "invalid_message",
    });
  });

  it("une plage disjointe donne un désaccord de protocole avant même de tester le token (sans max)", () => {
    let tested = false;
    const decision = decideHandshake(
      hello({
        protocolVersion: PROTOCOL_VERSION + 1,
        tokenMatches: () => {
          tested = true;
          return false;
        },
      }),
    );
    expect(decision).toEqual({ kind: "mismatch", outdated: "bridge", maintenance: false });
    expect(tested).toBe(false);
  });

  it("app trop ancienne : désaccord sans maintenance, token non testé", () => {
    let tested = false;
    const decision = decideHandshake(
      hello({
        protocolVersion: 3,
        maxProtocolVersion: 11,
        tokenMatches: () => {
          tested = true;
          return true;
        },
      }),
    );
    expect(decision).toEqual({ kind: "mismatch", outdated: "app", maintenance: false });
    expect(tested).toBe(false);
  });

  it("bridge trop ancien, max présent, token valide : session de maintenance", () => {
    expect(
      decideHandshake(hello({ protocolVersion: TOO_NEW, maxProtocolVersion: TOO_NEW + 1 })),
    ).toEqual({
      kind: "mismatch",
      outdated: "bridge",
      maintenance: true,
    });
  });

  it("bridge trop ancien, max présent, mauvais token : refus ordinaire, rien de plus", () => {
    expect(
      decideHandshake(
        hello({
          protocolVersion: TOO_NEW,
          maxProtocolVersion: TOO_NEW + 1,
          tokenMatches: () => false,
        }),
      ),
    ).toEqual({ kind: "mismatch", outdated: "bridge", maintenance: false });
  });

  it("un mauvais token donne invalid_token", () => {
    expect(decideHandshake(hello({ tokenMatches: () => false }))).toEqual({
      kind: "rejected",
      reason: "invalid_token",
    });
  });
});

describe("decideHandshake : app.pair", () => {
  const pair = (
    over: Partial<{
      protocolVersion: number;
      maxProtocolVersion: number;
      verdict: PairingCodeVerdict;
    }> = {},
    calls: string[] = [],
  ) =>
    decideHandshake({
      kind: "pair",
      protocolVersion: over.protocolVersion ?? PROTOCOL_VERSION,
      ...(over.maxProtocolVersion === undefined
        ? {}
        : { maxProtocolVersion: over.maxProtocolVersion }),
      redeemCode: () => {
        calls.push("redeem");
        return over.verdict ?? "paired";
      },
    });

  it("accepte un code valide avec la version négociée", () => {
    expect(pair()).toEqual({ kind: "accepted", protocolVersion: PROTOCOL_VERSION });
    expect(
      pair({
        protocolVersion: MIN_PROTOCOL_VERSION,
        maxProtocolVersion: MIN_PROTOCOL_VERSION + 1,
      }),
    ).toEqual({ kind: "accepted", protocolVersion: PROTOCOL_VERSION });
  });

  it("une plage disjointe : désaccord sans maintenance ni essai consommé, même avec max", () => {
    const calls: string[] = [];
    expect(pair({ protocolVersion: TOO_NEW, maxProtocolVersion: TOO_NEW + 1 }, calls)).toEqual({
      kind: "mismatch",
      outdated: "bridge",
      maintenance: false,
    });
    expect(calls).toEqual([]);
  });

  it("un code refusé donne invalid_code", () => {
    expect(pair({ verdict: "invalid_code" })).toEqual({ kind: "rejected", reason: "invalid_code" });
  });

  it("un guichet verrouillé donne too_many_attempts", () => {
    expect(pair({ verdict: "too_many_attempts" })).toEqual({
      kind: "rejected",
      reason: "too_many_attempts",
    });
  });

  it("un code de lien valide (paired_with_link_code) authentifie la connexion", () => {
    expect(pair({ verdict: "paired_with_link_code" }).kind).toBe("accepted");
  });
});
