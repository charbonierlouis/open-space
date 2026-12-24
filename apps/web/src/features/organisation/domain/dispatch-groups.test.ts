import { describe, expect, it } from "vitest";
import { DISPATCH_LEASE_MS } from "@open-space/shared/domain";
import {
  agentFixture,
  agentGroupFixture,
  officeFixture,
  taskFixture,
} from "@/testing/organisation-fixtures";
import { dispatchWaitReason, selectDispatchable, taskCandidates } from "./dispatch";
import type { Task } from "./task";

// Répartition d'une tâche confiée à un groupe (#415). Les règles des tâches confiées à un agent sont
// vérifiées par `dispatch.test.ts`, inchangé.

const NOW = 10_000_000;
const EXPIRED = NOW - DISPATCH_LEASE_MS - 1;
const offices = [officeFixture()];
const agents = ["lea", "tom", "zoe"].map((id) => agentFixture({ id }));
const devs = agentGroupFixture({ id: "devs", memberIds: ["lea", "tom"] });
const grouped = (override: Partial<Task> = {}) =>
  taskFixture({ id: "t1", groupId: "devs", agentId: null, ...override });
const select = (tasks: Task[], { capacity = 9, groups = [devs], who = agents } = {}) =>
  selectDispatchable(tasks, who, offices, capacity, NOW, groups).map((t) => [t.id, t.agentId]);

describe("taskCandidates : qui peut prendre la tâche", () => {
  const candidates = (task: Task, groups = [devs]) => taskCandidates(task, groups, NOW);

  it("tâche confiée à un agent : lui seul ; sans agent ni groupe : personne", () => {
    expect(candidates(taskFixture({ agentId: "zoe" }))).toEqual(["zoe"]);
    expect(candidates(taskFixture({ agentId: null }))).toEqual([]);
  });

  it("tâche de groupe sans agent : tous les membres, dans leur ordre", () => {
    expect(candidates(grouped())).toEqual(["lea", "tom"]);
  });

  it("réservation expirée sans démarrage : tous les membres", () => {
    const task = grouped({ agentId: "tom", attempt: { id: "a", claimedAt: EXPIRED } });
    expect(candidates(task)).toEqual(["lea", "tom"]);
  });

  it("agent sans réservation (retour de revue) : lui seul, ou le groupe s'il n'en est plus membre", () => {
    expect(candidates(grouped({ agentId: "tom" }))).toEqual(["tom"]);
    expect(candidates(grouped({ agentId: "zoe" }))).toEqual(["lea", "tom"]);
  });

  it("groupe vide ou introuvable : personne", () => {
    expect(candidates(grouped(), [{ ...devs, memberIds: [] }])).toEqual([]);
    expect(candidates(grouped(), [])).toEqual([]);
  });
});

describe("selectDispatchable : tâches de groupe", () => {
  it("la tâche part chez le premier membre libre, dans l'ordre affiché", () => {
    expect(select([grouped()])).toEqual([["t1", "lea"]]);
    const busy = taskFixture({ id: "b", agentId: "lea", status: "in_progress" });
    expect(select([busy, grouped()])).toEqual([["t1", "tom"]]);
  });

  it("deux tâches, deux membres libres : elles partent ensemble ; la troisième attend", () => {
    const tasks = [1, 2, 3].map((n) => grouped({ id: `t${n}`, createdAt: n }));
    expect(select(tasks)).toEqual([
      ["t1", "lea"],
      ["t2", "tom"],
    ]);
  });

  it("un seul parcours, de la plus ancienne à la plus récente, groupes et agents mêlés", () => {
    const own = (createdAt: number) => taskFixture({ id: "own", agentId: "lea", createdAt });
    expect(select([own(2), grouped({ createdAt: 1 })])).toEqual([["t1", "lea"]]);
    expect(select([own(1), grouped({ createdAt: 2 })])).toEqual([
      ["own", "lea"],
      ["t1", "tom"],
    ]);
  });

  it("respecte la limite de places, réservations comprises", () => {
    const tasks = [1, 2].map((n) => grouped({ id: `t${n}`, createdAt: n }));
    expect(select(tasks, { capacity: 1 })).toEqual([["t1", "lea"]]);
    const claimed = grouped({ agentId: "lea", attempt: { id: "a", claimedAt: NOW } });
    expect(select([claimed, grouped({ id: "t2" })], { capacity: 2 })).toEqual([["t2", "tom"]]);
    expect(select([claimed, grouped({ id: "t2" })], { capacity: 1 })).toEqual([]);
  });

  it("tous les membres occupés, groupe vide, ou membre d'un autre bureau : rien ne part", () => {
    const busy = ["lea", "tom"].map((id) =>
      taskFixture({ id, agentId: id, status: "in_progress" }),
    );
    expect(select([...busy, grouped()])).toEqual([]);
    expect(select([grouped()], { groups: [{ ...devs, memberIds: [] }] })).toEqual([]);
    const moved = agents.map((agent) => ({ ...agent, officeId: "ailleurs" }));
    expect(select([grouped()], { who: moved })).toEqual([]);
  });

  it("une tâche à valider, un échec à relancer ou une question n'occupent pas le membre", () => {
    const failure = { kind: "failed", reason: "execution_error", message: "x" } as const;
    const idle = [
      grouped({ id: "r", agentId: "lea", status: "review" }),
      grouped({ id: "f", agentId: "lea", failure }),
      grouped({
        id: "q",
        agentId: "lea",
        status: "in_progress",
        pendingQuestion: { text: "?", askedAt: 1, attemptId: "a" },
      }),
    ];
    expect(select([...idle, grouped()])).toEqual([["t1", "lea"]]);
  });

  it("une session perdue attend « Relancer »", () => {
    expect(select([grouped({ agentId: "lea", failure: { kind: "lost", message: "x" } })])).toEqual(
      [],
    );
  });
});

it("dispatchWaitReason : une tâche de groupe attend aussi le projet du bureau", () => {
  expect(dispatchWaitReason(grouped(), { workingDirectory: "" })).toBe("waiting_for_project");
  expect(dispatchWaitReason(grouped(), { workingDirectory: "web" })).toBeNull();
});
