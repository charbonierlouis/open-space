import { describe, expect, it } from "vitest";
import {
  MAX_PAIRING_CODE_FAILURES,
  PAIRING_CODE_TTL_MS,
  PAIRING_LOCKOUT_BASE_MS,
  PairingDesk,
  type IssuedPairingCode,
} from "../domain/connection/pairing-desk";
import { FakeClock } from "../testing/fake-clock";
import { ManualScheduler } from "../testing/manual-scheduler";
import type { PairingCodeDisplay } from "./ports/pairing-code-display";
import type { PairingSecrets } from "./ports/pairing-secrets";
import { RotatePairingCode } from "./rotate-pairing-code";

/** Secrets de test : codes successifs `CODE01`, `CODE02`… */
class SequenceSecrets implements PairingSecrets {
  private n = 0;
  generateToken(): string {
    return "token";
  }
  generatePairingCode(): string {
    this.n++;
    return `CODE0${this.n}`;
  }
  matches(expected: string, received: string): boolean {
    return expected === received;
  }
}

class RecordingDisplay implements PairingCodeDisplay {
  readonly shown: IssuedPairingCode[] = [];
  readonly locked: number[] = [];
  show(code: IssuedPairingCode): void {
    this.shown.push(code);
  }
  showLocked(until: number): void {
    this.locked.push(until);
  }
}

function setup() {
  const desk = new PairingDesk();
  const clock = new FakeClock(1_000);
  const scheduler = new ManualScheduler();
  const display = new RecordingDisplay();
  const rotation = new RotatePairingCode({
    desk,
    secrets: new SequenceSecrets(),
    display,
    clock,
    scheduler,
  });
  return { desk, clock, scheduler, display, rotation };
}

const fail = (desk: PairingDesk, now: number) => {
  for (let i = 0; i < MAX_PAIRING_CODE_FAILURES; i++) desk.redeem(() => false, now);
};

describe("RotatePairingCode", () => {
  it("émet et affiche un code au démarrage, avec une expiration programmée", () => {
    const { display, scheduler, rotation } = setup();
    rotation.start();
    expect(display.shown).toEqual([{ code: "CODE01", expiresAt: 1_000 + PAIRING_CODE_TTL_MS }]);
    expect(scheduler.pendingDelays).toEqual([PAIRING_CODE_TTL_MS]);
  });

  it("à l'expiration, remplace le code et reprogramme", () => {
    const { clock, display, scheduler, desk, rotation } = setup();
    rotation.start();
    clock.advance(PAIRING_CODE_TTL_MS);
    scheduler.fireAll();
    expect(display.shown.map((c) => c.code)).toEqual(["CODE01", "CODE02"]);
    expect(desk.redeem((expected) => expected === "CODE01", clock.now())).toBe("invalid_code");
    expect(scheduler.pendingDelays).toEqual([PAIRING_CODE_TTL_MS]);
  });

  it("après un appairage réussi, émet un nouveau code et annule l'ancienne minuterie", () => {
    const { clock, display, scheduler, desk, rotation } = setup();
    rotation.start();
    desk.redeem((expected) => expected === "CODE01", clock.now());
    rotation.afterAttempt("paired");
    expect(display.shown.map((c) => c.code)).toEqual(["CODE01", "CODE02"]);
    expect(scheduler.pendingDelays).toEqual([PAIRING_CODE_TTL_MS]);
  });

  it("un échec simple ne change rien", () => {
    const { clock, display, desk, rotation } = setup();
    rotation.start();
    desk.redeem(() => false, clock.now());
    rotation.afterAttempt("invalid_code");
    expect(display.shown).toHaveLength(1);
    expect(display.locked).toEqual([]);
  });

  it("quand le code est brûlé : affiche le verrouillage et programme le nouveau code à sa fin", () => {
    const { clock, display, scheduler, desk, rotation } = setup();
    rotation.start();
    fail(desk, clock.now());
    rotation.afterAttempt("invalid_code");
    expect(display.locked).toEqual([1_000 + PAIRING_LOCKOUT_BASE_MS]);
    expect(scheduler.pendingDelays).toEqual([PAIRING_LOCKOUT_BASE_MS]);

    clock.advance(PAIRING_LOCKOUT_BASE_MS);
    scheduler.fireAll();
    expect(display.shown.map((c) => c.code)).toEqual(["CODE01", "CODE02"]);
  });

  it("n'affiche le verrouillage qu'une fois, même si d'autres essais arrivent", () => {
    const { clock, display, scheduler, desk, rotation } = setup();
    rotation.start();
    fail(desk, clock.now());
    rotation.afterAttempt("invalid_code");
    rotation.afterAttempt("too_many_attempts");
    rotation.afterAttempt("too_many_attempts");
    expect(display.locked).toHaveLength(1);
    expect(scheduler.pendingDelays).toEqual([PAIRING_LOCKOUT_BASE_MS]);
  });

  it("minuterie en avance de 1 ms sur l'horloge : ne ré-annonce pas le verrouillage et reprogramme", () => {
    const { clock, display, scheduler, desk, rotation } = setup();
    rotation.start();
    fail(desk, clock.now());
    rotation.afterAttempt("invalid_code");
    clock.advance(PAIRING_LOCKOUT_BASE_MS - 1);
    scheduler.fireAll();
    expect(display.locked).toHaveLength(1);
    expect(display.shown).toHaveLength(1);
    expect(scheduler.pendingDelays).toEqual([1]);

    clock.advance(1);
    scheduler.fireAll();
    expect(display.shown.map((c) => c.code)).toEqual(["CODE01", "CODE02"]);
  });

  it("après la fin d'un verrouillage, un nouveau verrouillage est de nouveau annoncé (durée doublée)", () => {
    const { clock, display, desk, scheduler, rotation } = setup();
    rotation.start();
    fail(desk, clock.now());
    rotation.afterAttempt("invalid_code");
    clock.advance(PAIRING_LOCKOUT_BASE_MS);
    scheduler.fireAll();
    fail(desk, clock.now());
    rotation.afterAttempt("invalid_code");
    expect(display.locked).toEqual([
      1_000 + PAIRING_LOCKOUT_BASE_MS,
      1_000 + PAIRING_LOCKOUT_BASE_MS + 2 * PAIRING_LOCKOUT_BASE_MS,
    ]);
  });

  it("stop annule la minuterie et n'émet plus rien, même si une rotation tardive arrive", () => {
    const { clock, display, scheduler, desk, rotation } = setup();
    rotation.start();
    rotation.stop();
    expect(scheduler.pendingDelays).toEqual([]);
    clock.advance(PAIRING_CODE_TTL_MS);
    scheduler.fireAll();
    rotation.afterAttempt("paired");
    fail(desk, clock.now());
    rotation.afterAttempt("invalid_code");
    expect(display.shown).toHaveLength(1);
    expect(display.locked).toEqual([]);
    expect(scheduler.pendingDelays).toEqual([]);
  });
});

describe("RotatePairingCode : code de lien (#80)", () => {
  it("un appairage par code de lien ne fait pas tourner le code affiché", () => {
    const { display, scheduler, rotation } = setup();
    rotation.start();
    rotation.afterAttempt("paired_with_link_code");
    expect(display.shown.map((c) => c.code)).toEqual(["CODE01"]);
    expect(scheduler.pendingDelays).toEqual([PAIRING_CODE_TTL_MS]);
  });
});
