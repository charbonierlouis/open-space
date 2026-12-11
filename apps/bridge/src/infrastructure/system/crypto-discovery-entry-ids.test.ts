import { DISCOVERY_ENTRY_ID_PATTERN } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { CryptoDiscoveryEntryIds } from "./crypto-discovery-entry-ids";

describe("CryptoDiscoveryEntryIds", () => {
  it("identifiants au format du contrat, d'au moins 128 bits (22 caractères en base64url)", () => {
    const id = new CryptoDiscoveryEntryIds().newEntryId();
    expect(DISCOVERY_ENTRY_ID_PATTERN.test(id)).toBe(true);
    expect(id.length).toBeGreaterThanOrEqual(22);
  });

  it("aléatoires : jamais deux fois le même", () => {
    const ids = new CryptoDiscoveryEntryIds();
    const seen = new Set(Array.from({ length: 2000 }, () => ids.newEntryId()));
    expect(seen.size).toBe(2000);
  });
});
