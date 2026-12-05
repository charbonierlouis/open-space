import { describe, expect, it } from "vitest";
import {
  decideToolUse,
  gitWriteDenial,
  interactiveToolDenial,
  outsideWorkspaceDenial,
  type ToolGuardFacts,
} from "./tool-guard";

const safe: ToolGuardFacts = { confinementDenial: null, writesAutoExecutedFile: false };
const policy = (allowedTools: string[], toolApproval: "ask_always" | "auto_read_only") => ({
  allowedTools,
  toolApproval,
});

describe("decideToolUse (décision pure)", () => {
  it("un outil non listé est soumis à l'utilisateur", () => {
    expect(decideToolUse(policy([], "ask_always"), "Bash", safe)).toEqual({ decision: "ask" });
  });

  it("un outil autorisé n'appelle aucune décision", () => {
    expect(decideToolUse(policy(["Bash"], "ask_always"), "Bash", safe)).toEqual({
      decision: "none",
    });
  });

  it("la lecture seule est auto-approuvée en auto_read_only", () => {
    expect(decideToolUse(policy([], "auto_read_only"), "Read", safe).decision).toBe("none");
    expect(decideToolUse(policy([], "ask_always"), "Read", safe).decision).toBe("ask");
  });

  it("le refus de confinement l'emporte sur tout", () => {
    const denial = outsideWorkspaceDenial("Read");
    expect(
      decideToolUse(policy(["Read"], "ask_always"), "Read", {
        confinementDenial: denial,
        writesAutoExecutedFile: true,
      }),
    ).toBe(denial);
  });

  it("l'écriture d'un fichier auto-exécuté demande, même pour un outil autorisé", () => {
    expect(
      decideToolUse(policy(["Write"], "ask_always"), "Write", {
        confinementDenial: null,
        writesAutoExecutedFile: true,
      }),
    ).toEqual({ decision: "ask" });
  });

  it("un outil interactif est refusé même s'il est autorisé", () => {
    const result = decideToolUse(
      policy(["AskUserQuestion"], "ask_always"),
      "AskUserQuestion",
      safe,
    );
    expect(result).toEqual(interactiveToolDenial("AskUserQuestion"));
    expect(result).toMatchObject({
      decision: "deny",
      reason: expect.stringContaining("AskUserQuestion"),
    });
  });

  it("l'écriture auto-exécutée passe avant le refus d'outil interactif", () => {
    expect(
      decideToolUse(policy([], "ask_always"), "ExitPlanMode", {
        confinementDenial: null,
        writesAutoExecutedFile: true,
      }),
    ).toEqual({ decision: "ask" });
  });
});

describe("decideToolUse : outil de déclaration d'un livrable (#124)", () => {
  const TOOL = "mcp__open_space_deliverables__declare_deliverable";

  it("n'appelle aucune décision, en étape de travail comme de contrôle, même hors allowedTools", () => {
    expect(decideToolUse(policy([], "ask_always"), TOOL, safe)).toEqual({ decision: "none" });
    expect(decideToolUse({ ...policy([], "ask_always"), stepKind: "check" }, TOOL, safe)).toEqual({
      decision: "none",
    });
  });

  it("le refus de confinement l'emporte toujours", () => {
    const denial = outsideWorkspaceDenial(TOOL);
    expect(
      decideToolUse(policy([], "ask_always"), TOOL, { ...safe, confinementDenial: denial }),
    ).toEqual(denial);
  });

  it("un outil de même nom court d'un autre serveur reste soumis à l'utilisateur", () => {
    expect(
      decideToolUse(policy([], "ask_always"), "mcp__autre__declare_deliverable", safe),
    ).toEqual({
      decision: "ask",
    });
  });
});

describe("messages de refus", () => {
  it("nomment l'outil", () => {
    expect(outsideWorkspaceDenial("Glob").reason).toBe(
      "L'outil « Glob » ne peut accéder qu'au dossier de travail de cette tâche.",
    );
    expect(gitWriteDenial("Edit").reason).toContain("dossier .git");
  });
});
