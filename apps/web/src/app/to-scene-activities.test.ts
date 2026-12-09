import { describe, expect, it } from "vitest";
import { applyToBoard, type LiveBoard } from "@/features/agent-sessions/domain/live-activity";
import { agentBubbles } from "@/features/office-scene/domain/agent-bubble";
import { poseKindFor } from "@/features/office-scene/domain/agent-pose";
import { computeFloorPlan } from "@/features/office-scene/domain/floor-plan";
import { sameSceneActivities, toSceneActivities } from "./to-scene-activities";

const board: LiveBoard = {
  a1: {
    agentId: "a1",
    taskId: "t1",
    activity: "editing",
    detail: "Édite src/app.ts",
    lastMessage: "Je modifie le fichier",
    since: 1,
  },
  a2: { agentId: "a2", taskId: "t2", activity: "thinking", since: 2 },
};

describe("toSceneActivities : l'activité en direct, réduite à ce que la scène affiche", () => {
  it("ne garde que l'activité et le détail (jamais le dernier message, la tâche ni l'horodatage)", () => {
    expect(toSceneActivities(board)).toEqual({
      a1: { activity: "editing", detail: "Édite src/app.ts" },
      a2: { activity: "thinking" },
    });
  });

  it("un tableau vide (déconnecté, tous au repos) donne une scène sans activité", () => {
    expect(toSceneActivities({})).toEqual({});
  });
});

describe("sameSceneActivities : un nouveau message ne redessine pas la scène", () => {
  it("égal quand seuls le dernier message ou l'horodatage changent", () => {
    const next = applyToBoard(
      board,
      { type: "message", agentId: "a1", taskId: "t1", text: "Autre message" },
      99,
    );
    expect(sameSceneActivities(toSceneActivities(board), toSceneActivities(next))).toBe(true);
  });

  it("différent dès qu'une activité, un détail ou un agent change", () => {
    const base = toSceneActivities(board);
    expect(sameSceneActivities(base, { ...base, a2: { activity: "reading" } })).toBe(false);
    expect(
      sameSceneActivities(base, { ...base, a1: { activity: "editing", detail: "Édite b.ts" } }),
    ).toBe(false);
    expect(sameSceneActivities(base, { a1: base.a1! })).toBe(false);
  });
});

describe("temps réel : l'activité reçue change la pose et la bulle de l'agent (#8)", () => {
  const plan = computeFloorPlan([
    {
      id: "o1",
      name: "Dev",
      seats: 2,
      slot: { x: 0, y: 0 },
      ambiance: "light_wood",
      occupants: [{ id: "a1", color: "#e11d48" }],
    },
  ]);
  const status = (activity: "reading" | "editing" | "waiting_permission", detail?: string) =>
    ({
      type: "status",
      agentId: "a1",
      taskId: "t1",
      activity,
      ...(detail ? { detail } : {}),
    }) as const;

  it("lit, puis édite, puis attend un accord : pose et libellé suivent chaque statut", () => {
    let live: LiveBoard = {};
    const seen: [string, string | undefined][] = [];
    for (const event of [
      status("reading", "Lit README.md"),
      status("editing", "Édite src/app.ts"),
      status("waiting_permission"),
    ]) {
      live = applyToBoard(live, event, 0);
      const scene = toSceneActivities(live);
      seen.push([poseKindFor(scene.a1?.activity), agentBubbles(plan, scene)[0]?.label]);
    }
    expect(seen).toEqual([
      ["reading", "📂 Lit README.md"],
      ["typing", "⌨️ Édite src/app.ts"],
      ["hand-raised", "✋ Attend votre accord"],
    ]);
    // La tâche finie : l'agent retourne au repos, sans bulle.
    live = applyToBoard(
      live,
      { type: "task_finished", agentId: "a1", taskId: "t1", outcome: "completed" },
      0,
    );
    const scene = toSceneActivities(live);
    expect(poseKindFor(scene.a1?.activity)).toBe("rest");
    expect(agentBubbles(plan, scene)).toEqual([]);
  });
});
