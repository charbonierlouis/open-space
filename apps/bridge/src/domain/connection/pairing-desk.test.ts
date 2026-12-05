import { describe, expect, it } from "vitest";
import {
  MAX_PAIRING_CODE_FAILURES,
  PAIRING_CODE_TTL_MS,
  PAIRING_LOCKOUT_BASE_MS,
  LINK_CODE_TTL_MS,
  PAIRING_LOCKOUT_MAX_MS,
  PairingDesk,
} from "./pairing-desk";

const MINUTE = 60_000;
const right = (expected: string) => expected === "AAAAAA";
const wrong = () => false;

/** Guichet avec un code `AAAAAA` émis à `t = 0`. */
function open(): PairingDesk {
  const desk = new PairingDesk();
  desk.issue("AAAAAA", 0);
  return desk;
}

/** Brûle le code en cours par `MAX_PAIRING_CODE_FAILURES` échecs à l'instant `now`. */
function burn(desk: PairingDesk, now: number): void {
  for (let i = 0; i < MAX_PAIRING_CODE_FAILURES; i++) desk.redeem(wrong, now);
}

describe("constantes", () => {
  it("valent 10 min, 5 échecs, verrouillage de 1 à 60 min", () => {
    expect(PAIRING_CODE_TTL_MS).toBe(10 * MINUTE);
    expect(MAX_PAIRING_CODE_FAILURES).toBe(5);
    expect(PAIRING_LOCKOUT_BASE_MS).toBe(MINUTE);
    expect(PAIRING_LOCKOUT_MAX_MS).toBe(60 * MINUTE);
  });
});

describe("PairingDesk : émission", () => {
  it("renvoie le code avec son expiration à 10 min", () => {
    expect(new PairingDesk().issue("K7M4QX", 1_000)).toEqual({
      code: "K7M4QX",
      expiresAt: 1_000 + PAIRING_CODE_TTL_MS,
    });
  });

  it("un nouveau code remplace le précédent, qui devient invalide", () => {
    const desk = open();
    desk.issue("BBBBBB", 10);
    expect(desk.redeem(right, 20)).toBe("invalid_code");
    expect(desk.redeem((expected) => expected === "BBBBBB", 20)).toBe("paired");
  });
});

describe("PairingDesk : échange", () => {
  it("accepte le bon code, une seule fois", () => {
    const desk = open();
    expect(desk.redeem(right, 1)).toBe("paired");
    expect(desk.redeem(right, 2)).toBe("invalid_code");
  });

  it("compare au code en cours (le guichet fournit le code attendu)", () => {
    const seen: string[] = [];
    open().redeem((expected) => {
      seen.push(expected);
      return true;
    }, 1);
    expect(seen).toEqual(["AAAAAA"]);
  });

  it("refuse un mauvais code : invalid_code, le code reste valable", () => {
    const desk = open();
    expect(desk.redeem(wrong, 1)).toBe("invalid_code");
    expect(desk.redeem(right, 2)).toBe("paired");
  });

  it("refuse un code expiré comme un code erroné, sans le comparer", () => {
    const desk = open();
    let compared = false;
    const verdict = desk.redeem(() => {
      compared = true;
      return true;
    }, PAIRING_CODE_TTL_MS);
    expect(verdict).toBe("invalid_code");
    expect(compared).toBe(false);
  });

  it("accepte encore le code juste avant l'expiration", () => {
    expect(open().redeem(right, PAIRING_CODE_TTL_MS - 1)).toBe("paired");
  });

  it("refuse tout quand aucun code n'a été émis", () => {
    expect(new PairingDesk().redeem(() => true, 0)).toBe("invalid_code");
  });
});

describe("PairingDesk : anti-force brute", () => {
  it("le 5e échec brûle le code : même le bon code est ensuite refusé (too_many_attempts)", () => {
    const desk = open();
    for (let i = 0; i < MAX_PAIRING_CODE_FAILURES; i++) {
      expect(desk.redeem(wrong, 1)).toBe("invalid_code");
    }
    expect(desk.redeem(right, 2)).toBe("too_many_attempts");
  });

  it("4 échecs ne brûlent pas le code", () => {
    const desk = open();
    for (let i = 0; i < MAX_PAIRING_CODE_FAILURES - 1; i++) desk.redeem(wrong, 1);
    expect(desk.redeem(right, 2)).toBe("paired");
  });

  it("pendant le verrouillage, aucun code n'est émis et la fin est annoncée", () => {
    const desk = open();
    burn(desk, 100);
    expect(desk.issue("CCCCCC", 100 + PAIRING_LOCKOUT_BASE_MS - 1)).toEqual({
      lockedUntil: 100 + PAIRING_LOCKOUT_BASE_MS,
    });
    expect(desk.redeem(() => true, 100 + PAIRING_LOCKOUT_BASE_MS - 1)).toBe("too_many_attempts");
  });

  it("à la fin du verrouillage, un nouveau code peut être émis et accepté", () => {
    const desk = open();
    burn(desk, 100);
    const end = 100 + PAIRING_LOCKOUT_BASE_MS;
    expect(desk.issue("CCCCCC", end)).toEqual({
      code: "CCCCCC",
      expiresAt: end + PAIRING_CODE_TTL_MS,
    });
    expect(desk.redeem((expected) => expected === "CCCCCC", end + 1)).toBe("paired");
  });

  it("expose l'instant de fin du verrouillage, ou null", () => {
    const desk = open();
    expect(desk.lockedUntil(0)).toBeNull();
    burn(desk, 100);
    expect(desk.lockedUntil(100)).toBe(100 + PAIRING_LOCKOUT_BASE_MS);
    expect(desk.lockedUntil(100 + PAIRING_LOCKOUT_BASE_MS)).toBeNull();
  });

  it("la durée double à chaque code brûlé à la suite, jusqu'au plafond de 60 min", () => {
    const desk = new PairingDesk();
    let now = 0;
    const durations: number[] = [];
    for (let i = 0; i < 9; i++) {
      desk.issue("AAAAAA", now);
      burn(desk, now);
      const until = desk.lockedUntil(now)!;
      durations.push(until - now);
      now = until;
    }
    expect(durations.map((d) => d / MINUTE)).toEqual([1, 2, 4, 8, 16, 32, 60, 60, 60]);
  });

  it("un appairage réussi remet la durée à zéro", () => {
    const desk = new PairingDesk();
    let now = 0;
    for (let i = 0; i < 3; i++) {
      desk.issue("AAAAAA", now);
      burn(desk, now);
      now = desk.lockedUntil(now)!;
    }
    desk.issue("AAAAAA", now);
    expect(desk.redeem(right, now)).toBe("paired");
    desk.issue("AAAAAA", now);
    burn(desk, now);
    expect(desk.lockedUntil(now)! - now).toBe(PAIRING_LOCKOUT_BASE_MS);
  });

  it("un appairage réussi remet aussi le compte d'échecs à zéro", () => {
    const desk = open();
    for (let i = 0; i < MAX_PAIRING_CODE_FAILURES - 1; i++) desk.redeem(wrong, 1);
    expect(desk.redeem(right, 2)).toBe("paired");
    desk.issue("AAAAAA", 3);
    for (let i = 0; i < MAX_PAIRING_CODE_FAILURES - 1; i++) desk.redeem(wrong, 4);
    expect(desk.redeem(right, 5)).toBe("paired");
  });

  it("les échecs survivent à l'expiration du code : on ne gagne pas d'essais en attendant (≈ 5 par heure au pire)", () => {
    const desk = open();
    for (let i = 0; i < MAX_PAIRING_CODE_FAILURES - 1; i++) desk.redeem(wrong, 1);
    desk.issue("AAAAAA", PAIRING_CODE_TTL_MS);
    expect(desk.redeem(wrong, PAIRING_CODE_TTL_MS + 1)).toBe("invalid_code");
    expect(desk.lockedUntil(PAIRING_CODE_TTL_MS + 1)).not.toBeNull();
  });
});

describe("PairingDesk : code de lien (#80)", () => {
  const link = (expected: string) => expected === "LLLLLL";

  it("expire au bout de 2 min", () => {
    expect(LINK_CODE_TTL_MS).toBe(2 * MINUTE);
  });

  it("émet un code de lien avec son expiration à 2 min", () => {
    expect(new PairingDesk().issueLinkCode("LLLLLL", 1_000)).toEqual({
      code: "LLLLLL",
      expiresAt: 1_000 + LINK_CODE_TTL_MS,
    });
  });

  it("un code de lien valable donne paired_with_link_code, et le code affiché reste valable", () => {
    const desk = open();
    desk.issueLinkCode("LLLLLL", 0);
    expect(desk.redeem(link, 1)).toBe("paired_with_link_code");
    expect(desk.redeem(right, 2)).toBe("paired");
  });

  it("usage unique : réutilisé, il est refusé", () => {
    const desk = open();
    desk.issueLinkCode("LLLLLL", 0);
    desk.redeem(link, 1);
    expect(desk.redeem(link, 2)).toBe("invalid_code");
  });

  it("une nouvelle demande remplace le code de lien précédent", () => {
    const desk = open();
    desk.issueLinkCode("LLLLLL", 0);
    desk.issueLinkCode("MMMMMM", 1);
    expect(desk.redeem(link, 2)).toBe("invalid_code");
    expect(desk.redeem((e) => e === "MMMMMM", 3)).toBe("paired_with_link_code");
  });

  it("périmé (now >= expiresAt), il est refusé", () => {
    const desk = open();
    desk.issueLinkCode("LLLLLL", 0);
    expect(desk.redeem(link, LINK_CODE_TTL_MS)).toBe("invalid_code");
  });

  it("encore valable juste avant l'expiration", () => {
    const desk = open();
    desk.issueLinkCode("LLLLLL", 0);
    expect(desk.redeem(link, LINK_CODE_TTL_MS - 1)).toBe("paired_with_link_code");
  });

  it("le code affiché consommé ne touche pas au code de lien", () => {
    const desk = open();
    desk.issueLinkCode("LLLLLL", 0);
    expect(desk.redeem(right, 1)).toBe("paired");
    expect(desk.redeem(link, 2)).toBe("paired_with_link_code");
  });

  it("compare aux deux codes valables sans court-circuit (temps constant)", () => {
    const desk = open();
    desk.issueLinkCode("LLLLLL", 0);
    const seen: string[] = [];
    desk.redeem((expected) => {
      seen.push(expected);
      return expected === "AAAAAA";
    }, 1);
    expect(seen).toEqual(["AAAAAA", "LLLLLL"]);
  });

  it("un échec compte quel que soit le code visé, et le compteur est commun", () => {
    const desk = open();
    desk.issueLinkCode("LLLLLL", 0);
    for (let i = 0; i < MAX_PAIRING_CODE_FAILURES - 1; i++) desk.redeem(wrong, 1);
    expect(desk.redeem(wrong, 2)).toBe("invalid_code");
    expect(desk.lockedUntil(2)).not.toBeNull();
  });

  it("un code brûlé efface aussi le code de lien", () => {
    const desk = open();
    desk.issueLinkCode("LLLLLL", 0);
    burn(desk, 1);
    const later = 1 + PAIRING_LOCKOUT_BASE_MS;
    expect(desk.redeem(link, later)).toBe("invalid_code");
  });

  it("pendant un verrouillage, aucun code de lien n'est émis", () => {
    const desk = open();
    burn(desk, 1);
    expect(desk.issueLinkCode("LLLLLL", 2)).toEqual({ lockedUntil: 1 + PAIRING_LOCKOUT_BASE_MS });
  });

  it("un succès par le code de lien remet les échecs à zéro", () => {
    const desk = open();
    desk.issueLinkCode("LLLLLL", 0);
    for (let i = 0; i < MAX_PAIRING_CODE_FAILURES - 1; i++) desk.redeem(wrong, 1);
    expect(desk.redeem(link, 2)).toBe("paired_with_link_code");
    for (let i = 0; i < MAX_PAIRING_CODE_FAILURES - 1; i++) desk.redeem(wrong, 3);
    expect(desk.redeem(right, 4)).toBe("paired");
  });
});
