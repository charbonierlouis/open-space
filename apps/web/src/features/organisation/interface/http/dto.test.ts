import { describe, expect, it } from "vitest";
import {
  activityFixture,
  agentFixture,
  assignmentFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import type { AppCommand } from "@open-space/shared/contracts";
import type { TaskAssignment } from "../../domain/dispatch";
import { activityDto, agentDto, assignmentDto, officeDto, slotDto, taskDto } from "./dto";

type AssignCommand = Extract<AppCommand, { type: "task.assign" }>;

describe("DTO JSON", () => {
  it("expose un bureau avec horodatages en ms", () => {
    expect(officeDto(officeFixture({ createdAt: 5, updatedAt: 9 }))).toEqual({
      id: "office-1",
      kind: "standard",
      name: "Open Space",
      workingDirectory: "open-space",
      seats: 3,
      slot: { x: 0, y: 0 },
      ambiance: "light_wood",
      createdAt: 5,
      updatedAt: 9,
    });
  });

  it("expose un emplacement { x, y } (copie, aucun autre champ)", () => {
    const slot = { x: 2, y: -1, extra: true } as { x: number; y: number };
    expect(slotDto(slot)).toEqual({ x: 2, y: -1 });
  });

  it("expose un agent (outils copiés, apparence)", () => {
    expect(agentDto(agentFixture())).toEqual({
      id: "agent-1",
      kind: "hired",
      name: "Ada",
      role: "Développeuse",
      systemPrompt: "Tu es Ada.",
      allowedTools: ["Read", "Grep"],
      toolApproval: "auto_read_only",
      model: "",
      officeId: "office-1",
      appearance: { color: "#aabbcc" },
      createdAt: 1,
      updatedAt: 1,
    });
  });

  it("expose une tâche (résultat, échec, consommation)", () => {
    const failure = { kind: "failed", reason: "max_turns", message: "trop long" } as const;
    expect(taskDto(taskFixture({ status: "review", result: "fait", failure }))).toEqual({
      id: "task-1",
      title: "Écrire",
      description: "",
      status: "review",
      officeId: "office-1",
      agentId: "agent-1",
      result: "fait",
      resultTruncated: false,
      failure,
      usage: null,
      feedback: null,
      reviewedResult: null,
      reviewedResultTruncated: false,
      ceoDecision: null,
      createdAt: 1,
      updatedAt: 1,
    });
  });

  it("expose la décision du CEO (justification, consigne reformulée, date)", () => {
    const ceoDecision = {
      agentId: "agent-1",
      reason: "Elle connaît le front.",
      reformulatedPrompt: null,
      source: "user" as const,
      decidedAt: 5,
    };
    expect(taskDto(taskFixture({ ceoDecision }))).toMatchObject({ ceoDecision });
  });

  it("expose le résultat relu et sa troncature", () => {
    expect(
      taskDto(taskFixture({ reviewedResult: "avant", reviewedResultTruncated: true })),
    ).toMatchObject({ reviewedResult: "avant", reviewedResultTruncated: true });
  });

  it("expose le retour de relecture et le statut backlog", () => {
    expect(taskDto(taskFixture({ feedback: "Reprends" }))).toMatchObject({ feedback: "Reprends" });
    expect(taskDto(taskFixture({ status: "backlog", agentId: null }))).toMatchObject({
      status: "backlog",
      agentId: null,
    });
  });

  it("expose une entrée de journal", () => {
    expect(activityDto(activityFixture())).toEqual({
      id: "entry-1",
      at: 1,
      kind: "office.opened",
      officeId: null,
      agentId: null,
      taskId: null,
      message: "Bureau ouvert : Open Space",
    });
  });

  it("n'expose pas la tentative d'une tâche (détail interne de la répartition)", () => {
    const dto = taskDto(taskFixture({ attempt: { id: "att", claimedAt: 5 } }));
    expect(dto).not.toHaveProperty("attempt");
  });

  it("expose une affectation avec exactement la forme de task.assign (hors type)", () => {
    const assignment: TaskAssignment = {
      taskId: "t1",
      attemptId: "att",
      agent: {
        id: "a1",
        name: "Ada",
        systemPrompt: "p",
        allowedTools: ["Read"],
        toolApproval: "ask_always",
        model: "",
      },
      workingDirectory: "open-space",
      prompt: "Écrire",
    };
    const wire: Omit<AssignCommand, "type"> = assignmentDto(assignment);
    // Même forme dans les deux sens : un champ ajouté d'un côté seulement ne compile plus.
    const back: TaskAssignment = wire;
    expect(back).toEqual(assignment);
    expect(Object.keys(wire).sort()).toEqual(
      ["agent", "attemptId", "prompt", "taskId", "workingDirectory"].sort(),
    );
  });

  it("transmet la sorte d'étape ; absente, elle n'apparaît pas (étape de travail)", () => {
    const assignment: TaskAssignment = { ...assignmentFixture("t1"), stepKind: "check" };
    expect(assignmentDto(assignment).stepKind).toBe("check");
    expect(assignmentDto(assignmentFixture("t1"))).not.toHaveProperty("stepKind");
  });
});
