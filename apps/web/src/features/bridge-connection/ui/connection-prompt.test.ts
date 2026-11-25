import { describe, expect, it } from "vitest";
import { createConnectionPromptStore } from "./connection-prompt";

describe("createConnectionPromptStore", () => {
  it("partage un seul magasin pour la durée de la page (le repli en mémoire survit aux rendus)", () => {
    expect(createConnectionPromptStore()).toBe(createConnectionPromptStore());
    createConnectionPromptStore().markPrompted();
    expect(createConnectionPromptStore().wasPrompted()).toBe(true);
  });
});
