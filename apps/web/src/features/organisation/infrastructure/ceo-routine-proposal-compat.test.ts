import {
  CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION,
  CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";

describe("protocole v30 : proposition de routine du CEO (#223)", () => {
  it("le site annonce au moins la v30, la capacité exige la v30, ajout pur au-dessus de v29", () => {
    expect(CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION).toBe(30);
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(30);
    expect(CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION).toBe(29);
    // Un bridge v27 à v29 reste accepté : il n'enverra jamais de routine.
    expect(MIN_PROTOCOL_VERSION).toBe(27);
  });
});
