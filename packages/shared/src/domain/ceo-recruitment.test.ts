import { describe, expect, it } from "vitest";
import {
  CEO_RECRUITMENT_PROPOSAL_PROTOCOL_VERSION,
  CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
} from "./connection";

describe("protocole v31 : proposition de recrutement du CEO (#301)", () => {
  it("est un ajout pur au-dessus de la v30, sans abandonner de pair", () => {
    expect(CEO_RECRUITMENT_PROPOSAL_PROTOCOL_VERSION).toBe(31);
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(31);
    expect(CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION).toBe(30);
    expect(MIN_PROTOCOL_VERSION).toBe(27);
  });
});
