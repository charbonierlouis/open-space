import { describe, expect, it } from "vitest";
import { applyToBoard, type LiveBoard } from "@/features/agent-sessions/domain/live-activity";
import { agentBubbles } from "@/features/office-scene/domain/agent-bubble";
import { poseKindFor } from "@/features/office-scene/domain/agent-pose";
import { computeFloorPlan } from "@/features/office-scene/domain/floor-plan";
import type { PermissionRequest } from "@/features/agent-sessions/domain/session-events";
import {
  nextPermissionExpiry,
  sameSceneActivities,
  toSceneActivities,
} from "./to-scene-activities";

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

const request = (agentId: string, expiresAt = 10_000): PermissionRequest => ({
  requestId: `r-${agentId}-${expiresAt}`,
  agentId,
  taskId: "t1",
  toolUseId: "u1",
  tool: "Bash",
  title: "Exécuter une commande",
  input: {},
  truncated: false,
  expiresAt,
});

describe("détail : seulement pour la lecture et l'édition", () => {
  it("ne transmet jamais la commande d'un terminal, ni le détail d'une réflexion", () => {
    const scene = toSceneActivities({
      a1: {
        agentId: "a1",
        taskId: "t",
        activity: "running_command",
        detail: "Exécute : curl -H x",
        since: 1,
      },
      a2: { agentId: "a2", taskId: "t", activity: "thinking", detail: "Utilise mcp__x", since: 1 },
      a3: { agentId: "a3", taskId: "t", activity: "reading", detail: "Lit a.ts", since: 1 },
    });
    expect(scene).toEqual({
      a1: { activity: "running_command" },
      a2: { activity: "thinking" },
      a3: { activity: "reading", detail: "Lit a.ts" },
    });
  });

  it("une nouvelle commande ne change pas l'identité des activités (la scène ne se redessine pas)", () => {
    const at = (detail: string): LiveBoard => ({
      a1: { agentId: "a1", taskId: "t", activity: "running_command", detail, since: 1 },
    });
    expect(
      sameSceneActivities(
        toSceneActivities(at("Exécute : ls")),
        toSceneActivities(at("Exécute : cat .env")),
      ),
    ).toBe(true);
  });
});

describe("demande d'accord : la main levée vient des demandes en attente, pas du seul statut", () => {
  const waiting: LiveBoard = {
    a1: { agentId: "a1", taskId: "t", activity: "waiting_permission", since: 1 },
  };

  it("une demande en attente et valable lève la main, même si le statut n'a pas encore suivi", () => {
    const editing: LiveBoard = {
      a1: { agentId: "a1", taskId: "t", activity: "editing", detail: "Édite a.ts", since: 1 },
    };
    expect(toSceneActivities(editing, [request("a1")], 5_000).a1).toEqual({
      activity: "waiting_permission",
    });
  });

  it("accord répondu (plus de demande) : un statut resté « attend » ne garde pas la main levée", () => {
    expect(toSceneActivities(waiting, [], 5_000).a1!.activity).toBe("thinking");
  });

  it("accord expiré : plus de main levée", () => {
    expect(toSceneActivities(waiting, [request("a1", 4_000)], 5_000).a1!.activity).toBe("thinking");
    expect(toSceneActivities(waiting, [request("a1", 5_000)], 5_000).a1!.activity).toBe("thinking");
  });

  it("la demande d'un autre agent ne lève pas cette main", () => {
    expect(toSceneActivities(waiting, [request("a2")], 5_000).a1!.activity).toBe("thinking");
  });

  it("un agent absent du tableau mais qui a une demande valable est en attente", () => {
    expect(toSceneActivities({}, [request("a9")], 5_000)).toEqual({
      a9: { activity: "waiting_permission" },
    });
  });

  it("prochaine échéance : la plus proche des demandes encore valables, sinon aucune", () => {
    expect(nextPermissionExpiry([request("a", 9_000), request("b", 7_000)], 5_000)).toBe(7_000);
    expect(nextPermissionExpiry([request("a", 4_000)], 5_000)).toBeNull();
    expect(nextPermissionExpiry([], 5_000)).toBeNull();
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
      const scene = toSceneActivities(
        live,
        event.activity === "waiting_permission" ? [request("a1")] : [],
        0,
      );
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
