import { describe, expect, it } from "vitest";
import { workflowFixture } from "../../../testing/organisation-fixtures";
import { findDefaultWorkflow } from "../domain/default-workflows";
import { schemaAriaLabel, workflowSchema } from "./workflow-schema-view";

describe("mini-schéma des étapes", () => {
  it("étapes ordonnées depuis le départ, avec leur numéro et leur sorte", () => {
    const schema = workflowSchema(workflowFixture());
    expect(schema.map(({ position, title, type }) => [position, title, type])).toEqual([
      [1, "Écrire", "work"],
      [2, "Relire", "check"],
      [3, "Corriger", "work"],
    ]);
  });

  it("une étape de travail a une seule suite ; un contrôle a « Si c'est bon » et « Sinon »", () => {
    const [write, review, fix] = workflowSchema(workflowFixture());
    expect(write!.branches).toEqual([
      { label: "Ensuite", target: { kind: "step", position: 2, title: "Relire" }, loop: false },
    ]);
    expect(review!.branches).toEqual([
      { label: "Si c'est bon", target: { kind: "end" }, loop: false },
      {
        label: "Si ce n'est pas bon",
        target: { kind: "step", position: 3, title: "Corriger" },
        loop: false,
      },
    ]);
    // Corriger revient à Relire : c'est une boucle.
    expect(fix!.branches).toEqual([
      { label: "Ensuite", target: { kind: "step", position: 2, title: "Relire" }, loop: true },
    ]);
  });

  it("l'ordre suit le parcours depuis le départ, pas l'ordre du tableau", () => {
    const base = workflowFixture();
    const shuffled = workflowFixture({ steps: [base.steps[2]!, base.steps[1]!, base.steps[0]!] });
    expect(workflowSchema(shuffled).map((step) => step.title)).toEqual([
      "Écrire",
      "Relire",
      "Corriger",
    ]);
  });

  it("le workflow par défaut « Développement relu et testé » : toutes les branches sont décrites", () => {
    const schema = workflowSchema(findDefaultWorkflow("dev-reviewed-tested")!);
    expect(schema.length).toBeGreaterThanOrEqual(5);
    const checks = schema.filter((step) => step.type === "check");
    expect(checks.length).toBeGreaterThanOrEqual(3);
    for (const check of checks) {
      expect(check.branches.map((branch) => branch.label)).toEqual([
        "Si c'est bon",
        "Si ce n'est pas bon",
      ]);
      // Chaque contrôle KO renvoie à une correction : au moins une boucle partout.
      expect(check.branches[1]!.target.kind).toBe("step");
    }
    expect(schema.some((step) => step.branches.some((branch) => branch.loop))).toBe(true);
  });

  it("description accessible : tout le schéma en une phrase par étape", () => {
    expect(schemaAriaLabel(workflowFixture())).toBe(
      "Schéma de « Mon workflow » : " +
        "1. Écrire (travail), ensuite 2. Relire ; " +
        "2. Relire (contrôle), si c'est bon fin, si ce n'est pas bon 3. Corriger ; " +
        "3. Corriger (travail), ensuite retour à 2. Relire.",
    );
  });
});
