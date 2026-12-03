import { describe, expect, it } from "vitest";
import { DEFAULT_WORKFLOWS, findDefaultWorkflow, isDefaultWorkflowId } from "./default-workflows";
import {
  checkWorkflowDraft,
  duplicateWorkflow,
  reviseWorkflow,
  type WorkflowStep,
} from "./workflow";

/** Un workflow par défaut n'a pas d'agent : pour vérifier sa structure, on en désigne un par étape. */
const isAgent = () => true;
const withAgents = <T extends { steps: readonly WorkflowStep[] }>(workflow: T): T => ({
  ...workflow,
  steps: workflow.steps.map((step) => ({ ...step, agentId: "agent-1" })),
});

describe("workflows par défaut", () => {
  it("sont au nombre de trois, dans l'ordre de la boutique", () => {
    expect(DEFAULT_WORKFLOWS.map((workflow) => workflow.name)).toEqual([
      "Développement relu et testé",
      "Développement relu",
      "Rédaction relue",
    ]);
  });

  it("ont des identifiants stables et uniques", () => {
    expect(DEFAULT_WORKFLOWS.map((workflow) => workflow.id)).toEqual([
      "dev-reviewed-tested",
      "dev-reviewed",
      "writing-reviewed",
    ]);
  });

  it.each(DEFAULT_WORKFLOWS.map((workflow) => [workflow.name, workflow] as const))(
    "« %s » est valide (invariants du domaine) et générique : aucune étape n'a d'agent",
    (_name, workflow) => {
      expect(checkWorkflowDraft(withAgents(workflow), isAgent)).toMatchObject({ ok: true });
      expect(workflow.steps.every((step) => step.agentId === null)).toBe(true);
      expect(workflow.origin).toBe("builtin");
      expect(workflow.description.length).toBeGreaterThan(0);
    },
  );

  it("ne sont pas modifiables mais se dupliquent en workflow personnel valide", () => {
    for (const workflow of DEFAULT_WORKFLOWS) {
      expect(reviseWorkflow(workflow, { name: "X" }, 1, isAgent)).toMatchObject({
        ok: false,
        error: { code: "workflow_builtin" },
      });
      const copy = duplicateWorkflow(workflow, { id: "copie", now: 2 });
      expect(copy.origin).toBe("custom");
      // La copie est à compléter : il faut choisir un agent pour chaque étape avant de l'enregistrer.
      expect(checkWorkflowDraft(copy, isAgent)).toMatchObject({
        ok: false,
        error: { field: "steps.0.agentId" },
      });
      expect(checkWorkflowDraft(withAgents(copy), isAgent).ok).toBe(true);
    }
  });

  it("se retrouvent par identifiant", () => {
    expect(findDefaultWorkflow("dev-reviewed")?.name).toBe("Développement relu");
    expect(findDefaultWorkflow("inconnu")).toBeUndefined();
    expect(isDefaultWorkflowId("writing-reviewed")).toBe(true);
    expect(isDefaultWorkflowId("00000000-0000-4000-8000-000000000001")).toBe(false);
  });
});

describe("« Développement relu et testé » (exemple de #16)", () => {
  const workflow = findDefaultWorkflow("dev-reviewed-tested")!;
  const byId = new Map(workflow.steps.map((step) => [step.id, step]));
  const target = (step: string, branch: "next" | "onOk" | "onKo") => {
    const found = byId.get(step) as unknown as Record<string, { kind: string; stepId?: string }>;
    const continuation = found[branch]!;
    return continuation.kind === "end" ? "end" : continuation.stepId;
  };

  it("enchaîne développeur, relecture, sécurité, QA ; chaque contrôle renvoie vers une correction", () => {
    expect(workflow.startStepId).toBe("develop");
    expect(byId.get("develop")).toMatchObject({ type: "work" });
    expect(target("develop", "next")).toBe("review");
    expect(byId.get("review")).toMatchObject({ type: "check" });
    expect(target("review", "onOk")).toBe("security");
    expect(byId.get("security")).toMatchObject({ type: "check" });
    expect(target("security", "onOk")).toBe("qa");
    expect(byId.get("qa")).toMatchObject({ type: "check" });
    expect(target("qa", "onOk")).toBe("end");
  });

  it("une relecture, une sécurité ou une QA qui échoue mène à une correction (développeur) puis à la relecture", () => {
    for (const check of ["review", "security", "qa"]) {
      const fix = target(check, "onKo")!;
      expect(byId.get(fix)).toMatchObject({ type: "work" });
      expect(target(fix, "next")).toBe("review");
    }
  });
});

describe("« Développement relu » et « Rédaction relue »", () => {
  it("dev : développer, relire ; si ce n'est pas bon corriger puis relire, sinon terminer", () => {
    const workflow = findDefaultWorkflow("dev-reviewed")!;
    expect(workflow.steps.map((s) => [s.id, s.type])).toEqual([
      ["develop", "work"],
      ["review", "check"],
      ["fix", "work"],
    ]);
  });

  it("rédaction : rédiger, relire ; si ce n'est pas bon réécrire puis relire, sinon terminer", () => {
    const workflow = findDefaultWorkflow("writing-reviewed")!;
    expect(workflow.startStepId).toBe("write");
    expect(workflow.steps.map((s) => [s.id, s.type])).toEqual([
      ["write", "work"],
      ["review", "check"],
      ["rewrite", "work"],
    ]);
  });
});
