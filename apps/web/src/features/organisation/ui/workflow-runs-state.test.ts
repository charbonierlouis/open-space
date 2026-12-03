import { describe, expect, it } from "vitest";
import { taskFixture, workflowRunViewFixture } from "../../../testing/organisation-fixtures";
import {
  activeRuns,
  idsToLoad,
  pruneRuns,
  recordRun,
  taskKey,
  type RunsState,
} from "./workflow-runs-state";

const running = taskFixture({ id: "a", status: "in_progress", updatedAt: 5 });
const run = workflowRunViewFixture({ taskId: "a" });
const toView = (t: ReturnType<typeof taskFixture>) => {
  const { attempt: _attempt, ...view } = t;
  void _attempt;
  return view;
};

describe("quelles exécutions charger (une requête par tâche « En cours », jamais une par carte)", () => {
  it("une tâche « En cours » jamais lue est à charger", () => {
    expect(idsToLoad([toView(running)], {})).toEqual(["a"]);
  });

  it("une tâche déjà lue sous la même clé n'est pas relue ; la clé change quand la tâche change", () => {
    const state = recordRun({}, "a", taskKey(toView(running)), run, 1);
    expect(idsToLoad([toView(running)], state)).toEqual([]);
    const moved = toView({ ...running, updatedAt: 6 });
    expect(idsToLoad([moved], state)).toEqual(["a"]);
    const otherAgent = toView({ ...running, agentId: "agent-2" });
    expect(idsToLoad([otherAgent], state)).toEqual(["a"]);
  });

  it("« pas de workflow » est mémorisé aussi (404) : pas de requête à chaque rendu", () => {
    const state = recordRun({}, "a", taskKey(toView(running)), null, 1);
    expect(idsToLoad([toView(running)], state)).toEqual([]);
  });

  it("les autres colonnes ne sont pas lues d'office", () => {
    const others = (["backlog", "todo", "review", "done"] as const).map((status) =>
      toView(taskFixture({ id: status, status })),
    );
    expect(idsToLoad(others, {})).toEqual([]);
  });

  it("une tâche à valider dont on connaît l'exécution est relue quand elle change (arrêt, validation)", () => {
    const review = toView(taskFixture({ id: "a", status: "review", updatedAt: 9 }));
    const state = recordRun({}, "a", "ancienne-clé", run, 1);
    expect(idsToLoad([review], state)).toEqual(["a"]);
    const none = recordRun({}, "a", "ancienne-clé", null, 1);
    expect(idsToLoad([review], none)).toEqual([]);
  });
});

describe("réponses périmées", () => {
  it("une réponse plus ancienne que celle déjà notée est ignorée (même objet rendu)", () => {
    const fresh = recordRun({}, "a", "k2", run, 5);
    expect(recordRun(fresh, "a", "k1", null, 4)).toBe(fresh);
  });

  it("une réponse plus récente (ou de même rang) remplace", () => {
    const first = recordRun({}, "a", "k1", run, 5);
    expect(recordRun(first, "a", "k2", null, 6).a).toEqual({ key: "k2", run: null, seq: 6 });
    expect(recordRun(first, "a", "k3", null, 5).a?.key).toBe("k3");
  });
});

describe("état des exécutions", () => {
  it("recordRun remplace l'entrée de la tâche, sans toucher les autres", () => {
    const first = recordRun({}, "a", "k1", run, 1);
    const other = workflowRunViewFixture({ taskId: "b" });
    const both = recordRun(first, "b", "k2", other, 2);
    expect(both).toEqual({
      a: { key: "k1", run, seq: 1 },
      b: { key: "k2", run: other, seq: 2 },
    });
    expect(recordRun(both, "a", "k3", null, 3).a).toEqual({
      key: "k3",
      run: null,
      seq: 3,
    });
  });

  it("pruneRuns oublie les tâches qui n'existent plus (et rend le même objet s'il n'y a rien à retirer)", () => {
    const state: RunsState = { a: { key: "k", run, seq: 1 }, gone: { key: "k", run, seq: 1 } };
    expect(pruneRuns(state, [toView(running)])).toEqual({ a: { key: "k", run, seq: 1 } });
    const clean: RunsState = { a: { key: "k", run, seq: 1 } };
    expect(pruneRuns(clean, [toView(running)])).toBe(clean);
  });

  it("activeRuns : les exécutions connues, par tâche (sans les « pas de workflow »)", () => {
    const state: RunsState = { a: { key: "k", run, seq: 1 }, b: { key: "k", run: null, seq: 1 } };
    expect(activeRuns(state)).toEqual({ a: run });
  });
});
