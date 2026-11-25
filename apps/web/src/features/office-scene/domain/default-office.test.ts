import { describe, expect, it } from "vitest";
import { DEFAULT_SEATS } from "./default-office";
import { MAX_WORKSTATIONS } from "./office-layout";

describe("DEFAULT_SEATS", () => {
  it("vaut 6 postes (le maximum affiché)", () => {
    expect(DEFAULT_SEATS).toBe(MAX_WORKSTATIONS);
  });
});
