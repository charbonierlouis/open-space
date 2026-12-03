import { describe, expect, it } from "vitest";
import { DEFAULT_WORKFLOWS } from "../domain/default-workflows";
import { deleteCopy, emptyMineMessage, failureMessage, stepCountSummary } from "./workflows-view";

describe("stepCountSummary", () => {
  it("accorde étape(s) et contrôle(s)", () => {
    expect(stepCountSummary(1, 0)).toBe("1 étape");
    expect(stepCountSummary(2, 0)).toBe("2 étapes");
    expect(stepCountSummary(2, 1)).toBe("2 étapes dont 1 contrôle");
    expect(stepCountSummary(7, 3)).toBe("7 étapes dont 3 contrôles");
  });
});

describe("textes de la fenêtre Workflows", () => {
  it("confirmation de suppression : dit ce qui part, garde par défaut", () => {
    const copy = deleteCopy({ ...(DEFAULT_WORKFLOWS[0] as object), name: "Mon flux" } as never);
    expect(copy.title).toBe("Supprimer « Mon flux » ?");
    expect(copy.body).toMatch(/définitivement|ne peut pas être annulée/i);
    expect(copy.keepLabel).toBe("Garder");
    expect(copy.confirmLabel).toBe("Supprimer");
  });

  it("liste vide : invite à créer ou dupliquer", () => {
    expect(emptyMineMessage).toMatch(/créez|dupliquez/i);
  });

  it("messages d'échec en français selon la cause", () => {
    expect(failureMessage({ kind: "unavailable" })).toMatch(/réessayez/i);
    expect(failureMessage({ kind: "unauthenticated" })).toMatch(/session/i);
    expect(failureMessage({ kind: "rejected", code: "conflict", message: "Refusé." })).toBe(
      "Refusé.",
    );
  });
});
