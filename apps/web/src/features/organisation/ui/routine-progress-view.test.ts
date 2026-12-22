import { describe, expect, it } from "vitest";
import type { WorkflowProgress } from "../domain/workflow-run";
import { progressResult, progressText } from "./routine-progress-view";

const progress = (override: Partial<WorkflowProgress> = {}): WorkflowProgress => ({
  stepIndex: 2,
  stepCount: 4,
  stepTitle: "Dév",
  status: "running",
  ...override,
});

describe("progressText : l'avancement d'une exécution de workflow", () => {
  it("dit l'étape et l'état", () => {
    expect(progressText(progress())).toBe("Étape 2/4 : Dév (en cours)");
    expect(progressText(progress({ status: "paused" }))).toBe("En pause : Dév");
    expect(progressText(progress({ status: "done" }))).toBe("Terminé");
    expect(progressText(progress({ status: "stopped" }))).toBe("Arrêté à l'étape 2/4");
  });
});

describe("progressResult : l'avancement et ce que l'utilisateur doit encore faire", () => {
  it("un workflow fini garde l'état de la tâche : à valider ou validée", () => {
    const done = progress({ status: "done" });
    expect(progressResult(done, "to_validate")).toEqual({
      text: "Terminé · à valider",
      tone: "waiting",
    });
    expect(progressResult(done, "validated")).toEqual({ text: "Terminé · validé", tone: "good" });
    expect(progressResult(progress({ status: "stopped" }), "to_validate")).toEqual({
      text: "Arrêté à l'étape 2/4 · à valider",
      tone: "warning",
    });
  });

  it("en cours et en pause", () => {
    expect(progressResult(progress(), "running")).toEqual({
      text: "Étape 2/4 : Dév (en cours)",
      tone: "waiting",
    });
    expect(progressResult(progress({ status: "paused" }), "running")).toEqual({
      text: "En pause : Dév",
      tone: "warning",
    });
  });

  it("sans avancement, ou si la tâche a été refaite hors du workflow : rien, l'état de la tâche fait foi", () => {
    expect(progressResult(undefined, "running")).toBeNull();
    expect(progressResult(progress({ status: "done" }), "running")).toBeNull();
    expect(progressResult(progress({ status: "stopped" }), "failed")).toBeNull();
  });
});
