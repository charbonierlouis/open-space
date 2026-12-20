import {
  CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION,
  CLAUDE_LOGIN_PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";

describe("protocole v26 : proposition de routine du CEO (#223)", () => {
  it("le site annonce la v26, la capacité exige la v26, la plage des pairs reste ouverte", () => {
    expect(CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION).toBe(26);
    expect(PROTOCOL_VERSION).toBe(26);
    expect(CLAUDE_LOGIN_PROTOCOL_VERSION).toBe(25);
    // Un bridge v25 (ou plus ancien) reste accepté : il n'enverra jamais de routine.
    expect(MIN_PROTOCOL_VERSION).toBe(12);
  });
});
