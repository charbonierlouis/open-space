import { describe, expect, it } from "vitest";
import { workflowFixture } from "../../../testing/organisation-fixtures";
import { DEFAULT_WORKFLOWS } from "../domain/default-workflows";
import {
  deleteCopy,
  emptyMineMessage,
  failureMessage,
  stepCountSummary,
  workflowSections,
} from "./workflows-view";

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

describe("« Utiliser » sur une carte de la boutique (#75)", () => {
  const knows = (id: string) => id === "agent-1";

  it("un workflow par défaut : « Utiliser » ouvre sa copie dans l'éditeur (comme Dupliquer)", () => {
    const { defaults } = workflowSections([DEFAULT_WORKFLOWS[0]!], knows);
    expect(defaults[0]!.use).toEqual({ mode: "duplicate", disabled: false, hint: null });
  });

  it("un des miens : « Utiliser » ouvre le choix d'une tâche à lui confier", () => {
    const { mine } = workflowSections([workflowFixture()], knows);
    expect(mine[0]!.use).toEqual({ mode: "launch", disabled: false, hint: null });
  });

  it("un des miens à réparer : « Utiliser » est désactivé, avec la raison", () => {
    const broken = workflowFixture({
      steps: workflowFixture().steps.map((step) => ({ ...step, agentId: null })),
    });
    const { mine } = workflowSections([broken], knows);
    expect(mine[0]!.use).toEqual({
      mode: "launch",
      disabled: true,
      hint: "À réparer : modifiez-le pour choisir les agents de ses étapes.",
    });
  });

  it("la carte et le dialogue de lancement disent la même chose : un agent sans bureau désactive « Utiliser »", () => {
    const { mine } = workflowSections([workflowFixture()], knows, ["agent-1"]);
    expect(mine[0]!.use).toEqual({
      mode: "launch",
      disabled: true,
      hint: "Agent sans bureau : placez-le dans un bureau pour lancer ce workflow.",
    });
    expect(mine[0]!.needsRepair).toBe(false);
  });
});
