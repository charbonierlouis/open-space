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
      "Sautée : l'exécution précédente est en pause (2 échéances manquées)",
      "Ignorée : le destinataire n'est plus disponible",
    ]);
    expect(rows[0]).toMatchObject({ taskId: null, tone: "warning" });
  });

  it("une exécution de workflow dit son étape et s'ouvre sur le détail ; la tâche reste accessible (#234)", () => {
    const run = {
      ...taskRun({ id: "t1", status: "in_progress" }),
      workflowProgress: { stepIndex: 2, stepCount: 4, stepTitle: "Dév", status: "running" },
    } as RoutineRun;
    expect(historyRows([run], TZ, NOW)[0]).toMatchObject({
      taskId: "t1",
      outcome: "Étape 2/4 : Dév (en cours)",
      tone: "waiting",
      detailLabel: "Détail des étapes, exécution : lundi 7 décembre à 8:00",
      taskLabel: "Voir la tâche, exécution : lundi 7 décembre à 8:00",
    });
  });

  it("agent ou CEO : pas de détail d'étapes ; échéance sautée : ni détail ni tâche", () => {
    const skipped = {
      kind: "skipped",
      dueAt: due,
      reason: "computer_off",
      missedCount: 1,
    } as const;
    const [task, skip] = historyRows([taskRun({ status: "done" }), skipped], TZ, NOW);
    expect(task).toMatchObject({ detailLabel: null, outcome: "Validée" });
    expect(task?.taskLabel).not.toBeNull();
    expect(skip).toMatchObject({ detailLabel: null, taskLabel: null });
  });

  it("dit qu'il n'y a encore rien", () => {
    expect(HISTORY_EMPTY).toBe("Aucune exécution pour l'instant.");
  });
});
