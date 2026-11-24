import { describe, expect, it } from "vitest";
import { DEFAULT_OFFICE } from "./default-office";
import { MAX_WORKSTATIONS } from "./office-layout";

describe("DEFAULT_OFFICE", () => {
  it("est un bureau complet de 6 postes (le maximum affiché)", () => {
    expect(DEFAULT_OFFICE.seats).toBe(MAX_WORKSTATIONS);
    expect(DEFAULT_OFFICE.id).not.toBe("");
    expect(DEFAULT_OFFICE.name).not.toBe("");
  });
});
