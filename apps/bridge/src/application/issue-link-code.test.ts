import { describe, expect, it } from "vitest";
import {
  LINK_CODE_TTL_MS,
  MAX_PAIRING_CODE_FAILURES,
  PAIRING_LOCKOUT_BASE_MS,
  PairingDesk,
} from "../domain/connection/pairing-desk";
import { FakeClock } from "../testing/fake-clock";
import { IssueLinkCode } from "./issue-link-code";
import type { PairingSecrets } from "./ports/pairing-secrets";

class SequenceSecrets implements PairingSecrets {
  private n = 0;
  generateToken(): string {
    return "token";
  }
  generatePairingCode(): string {
    this.n++;
    return `LINK0${this.n}`;
  }
  matches(expected: string, received: string): boolean {
    return expected === received;
  }
}

function setup() {
  const desk = new PairingDesk();
  const clock = new FakeClock(5_000);
  return { desk, clock, issue: new IssueLinkCode({ desk, secrets: new SequenceSecrets(), clock }) };
}

describe("IssueLinkCode", () => {
  it("émet un code de lien avec son expiration, échangeable une fois sans toucher au code affiché", () => {
    const { desk, issue } = setup();
    desk.issue("SHOWN1", 5_000);
    expect(issue.execute()).toEqual({ code: "LINK01", expiresAt: 5_000 + LINK_CODE_TTL_MS });
    expect(desk.redeem((e) => e === "LINK01", 5_001)).toBe("paired_with_link_code");
    expect(desk.redeem((e) => e === "SHOWN1", 5_002)).toBe("paired");
  });

  it("une nouvelle demande remplace le code précédent", () => {
    const { desk, issue } = setup();
    issue.execute();
    issue.execute();
    expect(desk.redeem((e) => e === "LINK01", 5_001)).toBe("invalid_code");
    expect(desk.redeem((e) => e === "LINK02", 5_001)).toBe("paired_with_link_code");
  });

  it("refuse pendant un verrouillage et annonce sa fin", () => {
    const { desk, clock, issue } = setup();
    desk.issue("SHOWN1", 5_000);
    for (let i = 0; i < MAX_PAIRING_CODE_FAILURES; i++) desk.redeem(() => false, clock.now());
    expect(issue.execute()).toEqual({ lockedUntil: 5_000 + PAIRING_LOCKOUT_BASE_MS });
  });
});
