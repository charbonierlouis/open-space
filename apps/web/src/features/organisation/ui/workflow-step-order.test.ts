import { describe, expect, it } from "vitest";
import { workflowFixture } from "../../../testing/organisation-fixtures";
import { stepNumber, stepNumbers } from "./workflow-step-order";

describe("numéro d'une étape : une seule règle partout (schéma, lancement, suivi, historique)", () => {
  const base = workflowFixture();
  // Le départ (« review ») n'est pas la première étape du tableau.
  const startNotFirst = workflowFixture({
    startStepId: "review",
    steps: [base.steps[2]!, base.steps[1]!, base.steps[0]!],
  });

  it("suit l'ordre où les étapes sont écrites (celui de l'éditeur), à partir de 1", () => {
    expect(stepNumbers(startNotFirst.steps)).toEqual({ fix: 1, review: 2, write: 3 });
    expect(stepNumber(startNotFirst.steps, "write")).toBe(3);
  });

  it("une étape inconnue n'a pas de numéro (0)", () => {
    expect(stepNumber(base.steps, "fantome")).toBe(0);
  });
});
