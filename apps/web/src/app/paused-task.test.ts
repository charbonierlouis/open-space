import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  workflowRunFixture,
} from "@/testing/organisation-fixtures";
import { toTaskView } from "@/testing/to-task-view";
import { toAgentFlags } from "./to-scene-status";
import { pastilleContent } from "@/features/office-scene/domain/agent-bubble";
import { summariseDay } from "@/features/my-day/domain/day-summary";
import { routineLastResult } from "@/features/organisation/domain/routine";
import type { WorkflowRunView } from "@/features/organisation/application/workflow-run-api";
import { taskBoardView } from "@/features/organisation/ui/task-board-view";

const paused = taskFixture({
  status: "in_progress",
  attempt: { id: "at1", claimedAt: 1 },
  pausedAt: 5,
});
const board = (over: Partial<Parameters<typeof taskBoardView>[0]> = {}) =>
  taskBoardView({
    tasks: [toTaskView(paused)],
    offices: [officeFixture({ workingDirectory: "projet" })],
    agents: [agentFixture()],
    officeFilter: null,
    live: {
      linked: true,
      activities: {},
      permissions: [],
      disconnectedTaskIds: [],
      usagePaused: false,
    },
    ...over,
  });
const cards = (view: ReturnType<typeof board>) => view.columns.flatMap((column) => column.cards);

describe("une tâche en pause se voit partout (#423)", () => {
  it("sa carte dit « En pause », reste en cours, et la tâche suivante de l'agent dit pourquoi elle attend", () => {
    const next = taskFixture({ id: "task-2", createdAt: 9 });
    const [second, first] = cards(board({ tasks: [toTaskView(paused), toTaskView(next)] }));
    expect(first).toMatchObject({ status: "in_progress", line: { text: "⏸ En pause" } });
    expect(second!.line!.text).toMatch(/^Démarre dès que .* a fini$/);
  });

  it("une étape de workflow en pause est montrée comme telle", () => {
    const run = {
      ...workflowRunFixture({ taskId: "task-1", currentAttemptId: "at1" }),
      stopMessage: null,
      awaitingDispatch: false,
      current: true,
    } as unknown as WorkflowRunView;
    const [card] = cards(board({ runs: { "task-1": run } }));
    expect(card!.workflow).toMatchObject({ tone: "alert" });
    expect(card!.workflow!.text).toMatch(/en pause$/);
  });

  it("dans le bureau 3D, un texte distinct de la limite d'utilisation", () => {
    const flags = toAgentFlags([paused], [officeFixture()], true)["agent-1"]!;
    expect(pastilleContent({ offline: false, sharing: false, flags })).toEqual({
      state: "paused",
      text: "En pause",
    });
  });

  it("une routine montre son exécution en pause", () => {
    const task = { ...paused, routine: { routineId: "r1", dueAt: 3, manual: false } };
    expect(routineLastResult(task, null)).toEqual({ kind: "paused", dueAt: 3 });
  });

  it("le temps de pause n'est pas du temps de travail", () => {
    const noon = new Date(2026, 0, 5, 12).getTime();
    const at = (minutes: number, kind: string) => ({
      at: noon + minutes * 60_000,
      kind,
      agentId: "agent-1",
      taskId: "task-1",
    });
    const day = summariseDay(
      [
        at(0, "task.started"),
        at(10, "task.paused"),
        at(100, "task.resumed"),
        at(105, "task.completed"),
      ],
      noon + 200 * 60_000,
      [],
    );
    expect(day.workMs).toBe(15 * 60_000);
  });
});
