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
    const state = recordRun({}, "a", taskKey(toView(running)), run);
    expect(idsToLoad([toView(running)], state)).toEqual([]);
    const moved = toView({ ...running, updatedAt: 6 });
    expect(idsToLoad([moved], state)).toEqual(["a"]);
    const otherAgent = toView({ ...running, agentId: "agent-2" });
    expect(idsToLoad([otherAgent], state)).toEqual(["a"]);
  });

  it("« pas de workflow » est mémorisé aussi (404) : pas de requête à chaque rendu", () => {
    const state = recordRun({}, "a", taskKey(toView(running)), null);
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
    const state = recordRun({}, "a", "ancienne-clé", run);
    expect(idsToLoad([review], state)).toEqual(["a"]);
    const none = recordRun({}, "a", "ancienne-clé", null);
    expect(idsToLoad([review], none)).toEqual([]);
  });
});

describe("état des exécutions", () => {
  it("recordRun remplace l'entrée de la tâche, sans toucher les autres", () => {
    const first = recordRun({}, "a", "k1", run);
    const other = workflowRunViewFixture({ taskId: "b" });
    const both = recordRun(first, "b", "k2", other);
    expect(both).toEqual({ a: { key: "k1", run }, b: { key: "k2", run: other } });
    expect(recordRun(both, "a", "k3", null).a).toEqual({ key: "k3", run: null });
  });

  it("pruneRuns oublie les tâches qui n'existent plus (et rend le même objet s'il n'y a rien à retirer)", () => {
    const state: RunsState = { a: { key: "k", run }, gone: { key: "k", run } };
    expect(pruneRuns(state, [toView(running)])).toEqual({ a: { key: "k", run } });
    const clean: RunsState = { a: { key: "k", run } };
    expect(pruneRuns(clean, [toView(running)])).toBe(clean);
  });

  it("activeRuns : les exécutions connues, par tâche (sans les « pas de workflow »)", () => {
    const state: RunsState = { a: { key: "k", run }, b: { key: "k", run: null } };
    expect(activeRuns(state)).toEqual({ a: run });
  });
});
