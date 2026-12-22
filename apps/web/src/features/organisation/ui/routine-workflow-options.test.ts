import { describe, expect, it } from "vitest";
import { agentFixture, workflowFixture } from "../../../testing/organisation-fixtures";
import { DEFAULT_WORKFLOWS } from "../domain/default-workflows";
import { choosableWorkflows, optionLabel, workflowOptions } from "./routine-workflow-options";

const agents = [
  agentFixture({ id: "agent-1", name: "Rose" }),
  agentFixture({ id: "agent-free", name: "Basile", officeId: null }),
];
const withAgents = (ids: (string | null)[]) => {
  const workflow = workflowFixture({ id: "wf", name: "Livraison" });
  return {
    ...workflow,
    steps: workflow.steps.map((step, index) => ({ ...step, agentId: ids[index] ?? null })),
  };
};
const option = (ids: (string | null)[]) => workflowOptions([withAgents(ids)], agents)[0];

describe("workflowOptions : les workflows proposés à une routine", () => {
  it("donne l'aperçu des étapes, avec l'agent de chacune", () => {
    const ready = option(["agent-1", "agent-1", "agent-1"]);
    expect(ready).toMatchObject({ id: "wf", name: "Livraison", problem: null });
    expect(ready?.steps).toEqual([
      { number: 1, title: "Écrire", agent: "Rose", broken: false },
      { number: 2, title: "Relire", agent: "Rose", broken: false },
      { number: 3, title: "Corriger", agent: "Rose", broken: false },
    ]);
    expect(ready && optionLabel(ready)).toBe("Livraison");
  });

  it("signale l'étape sans agent d'un workflow à réparer, et dit quoi faire", () => {
    const broken = option(["agent-1", null, "agent-1"]);
    expect(broken?.steps[1]).toEqual({
      number: 2,
      title: "Relire",
      agent: "Agent à choisir",
      broken: true,
    });
    expect(broken?.problem).toEqual({
      title: "Ce workflow est à réparer",
      message:
        "L'étape 2 « Relire » n'a plus d'agent. Complétez-la dans l'éditeur de workflow avant d'enregistrer cette routine.",
      block: "Enregistrement impossible : réparez d'abord l'étape 2.",
    });
    expect(broken && optionLabel(broken)).toBe("Livraison (à réparer)");
  });

  it("accorde le message quand plusieurs étapes sont à réparer (agent renvoyé compris)", () => {
    expect(option(["parti", null, "agent-1"])?.problem).toMatchObject({
      message:
        "Les étapes 1 « Écrire » et 2 « Relire » n'ont plus d'agent. Complétez-les dans l'éditeur de workflow avant d'enregistrer cette routine.",
      block: "Enregistrement impossible : réparez d'abord les étapes 1 et 2.",
    });
  });

  it("un agent sans bureau empêche aussi le lancement", () => {
    expect(option(["agent-free", "agent-1", "agent-1"])?.problem?.title).toBe(
      "Un agent du workflow n'a pas de bureau",
    );
  });

  it("un workflow par défaut ne se lance pas tel quel : il est à dupliquer, après les personnels", () => {
    const builtin = DEFAULT_WORKFLOWS[0]!;
    const options = workflowOptions(
      [builtin, withAgents(["agent-1", "agent-1", "agent-1"])],
      agents,
    );
    expect(options.map((item) => item.id)).toEqual(["wf", builtin.id]);
    expect(options[1]?.problem?.block).toBe(
      "Enregistrement impossible : dupliquez d'abord ce workflow par défaut.",
    );
    expect(options[1] && optionLabel(options[1])).toBe(`${builtin.name} (par défaut, à dupliquer)`);
  });
});

describe("choosableWorkflows : ce que la liste montre", () => {
  const mine = workflowOptions([withAgents(["agent-1", "agent-1", "agent-1"])], agents);
  const builtins = workflowOptions([DEFAULT_WORKFLOWS[0]!], agents);

  it("vide sans workflow personnel : un workflow par défaut seul ne se lance pas", () => {
    expect(choosableWorkflows(builtins, "")).toEqual([]);
    expect(choosableWorkflows([...mine, ...builtins], "")).toHaveLength(2);
  });

  it("garde visible le choix actuel d'une routine existante, même par défaut", () => {
    expect(choosableWorkflows(builtins, builtins[0]!.id)).toEqual(builtins);
  });
});
