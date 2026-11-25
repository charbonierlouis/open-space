import { describe, expect, it } from "vitest";
import {
  activityFixture,
  agentFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import { activityDto, agentDto, officeDto, taskDto } from "./dto";

describe("DTO JSON", () => {
  it("expose un bureau avec horodatages en ms", () => {
    expect(officeDto(officeFixture({ createdAt: 5, updatedAt: 9 }))).toEqual({
      id: "office-1",
      name: "Open Space",
      workingDirectory: "open-space",
      seats: 3,
      createdAt: 5,
      updatedAt: 9,
    });
  });

  it("expose un agent (outils copiés, apparence)", () => {
    expect(agentDto(agentFixture())).toEqual({
      id: "agent-1",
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
      createdAt: 1,
      updatedAt: 1,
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
});
