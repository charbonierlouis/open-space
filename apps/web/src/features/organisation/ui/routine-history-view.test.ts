import { describe, expect, it } from "vitest";
import { taskFixture } from "../../../testing/organisation-fixtures";
import type { RoutineRun } from "../application/routine-api";
import type { RoutineSkipReason } from "../domain/routine";
import { historyRows, HISTORY_EMPTY } from "./routine-history-view";

const TZ = "Europe/Paris";
const NOW = Date.UTC(2026, 11, 10, 10, 0);
const due = Date.UTC(2026, 11, 7, 7, 0); // lundi 7 décembre, 8:00 à Paris

const taskRun = (status: Parameters<typeof taskFixture>[0], manual = false): RoutineRun => {
  const task = taskFixture({
    title: "Rapport",
    ...status,
    routine: { routineId: "r", dueAt: due, manual },
  });
  return { kind: "task", dueAt: due, task };
};

describe("historyRows : chaque exécution est une tâche liée", () => {
  it("dit la date, l'état de la tâche et garde son identifiant", () => {
    const rows = historyRows(
      [taskRun({ id: "t1", status: "done" }), taskRun({ id: "t2", status: "review" })],
      TZ,
      NOW,
    );
    expect(rows).toMatchObject([
      {
        key: "task:t1",
        taskId: "t1",
        when: "lundi 7 décembre à 8:00",
        outcome: "Validée",
        tone: "good",
      },
      { key: "task:t2", taskId: "t2", outcome: "À valider", tone: "waiting" },
    ]);
  });

  it("distingue à faire, en cours et échec", () => {
    const outcome = (override: Parameters<typeof taskFixture>[0]) =>
      historyRows([taskRun(override)], TZ, NOW)[0]?.outcome;
    expect(outcome({ status: "todo" })).toBe("En attente");
    expect(outcome({ status: "in_progress" })).toBe("En cours");
    expect(outcome({ status: "backlog" })).toBe("En attente");
    expect(outcome({ status: "todo", failure: { kind: "lost", message: "perdue" } })).toBe(
      "En échec",
    );
  });

  it("une exécution lancée à la main le dit", () => {
    const [row] = historyRows([taskRun({ status: "done" }, true)], TZ, NOW);
    expect(row?.when).toBe("lancée à la main · lundi 7 décembre à 8:00");
  });

  it("une échéance ignorée dit pourquoi, et combien d'échéances ont été manquées", () => {
    const skipped = (reason: RoutineSkipReason, missedCount: number): RoutineRun => ({
      kind: "skipped",
      dueAt: due,
      reason,
      missedCount,
    });
    const rows = historyRows(
      [
        skipped("computer_off", 3),
        skipped("computer_off", 1),
        skipped("previous_running", 1),
        skipped("previous_paused", 2),
        skipped("assignee_unavailable", 1),
      ],
      TZ,
      NOW,
    );
    expect(rows.map((row) => row.outcome)).toEqual([
      "Ignorée : l'ordinateur était éteint (3 échéances manquées)",
      "Ignorée : l'ordinateur était éteint",
      "Ignorée : l'exécution précédente n'était pas finie",
      "Sautée : le workflow attend votre action (2 échéances manquées)",
      "Ignorée : le destinataire n'est plus disponible",
    ]);
    expect(rows[0]).toMatchObject({ taskId: null, tone: "warning" });
  });

  it("dit qu'il n'y a encore rien", () => {
    expect(HISTORY_EMPTY).toBe("Aucune exécution pour l'instant.");
  });
});
