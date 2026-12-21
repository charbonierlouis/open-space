import { describe, expect, it } from "vitest";
import { agentFixture, taskFixture } from "../../../testing/organisation-fixtures";
import {
  MAX_HORIZON_MS,
  ON_TIME_TOLERANCE_MS,
  createRoutine,
  dueOccurrences,
  isRoutineRunFinished,
  nextOccurrences,
  pauseRoutine,
  planMaterialization,
  resumeRoutine,
  reviseRoutine,
  routineLastResult,
  routineTask,
  type Routine,
  type RoutineDraft,
} from "./routine";

const utc = (y: number, m: number, d: number, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Chaque lundi à 8:00, heure de Paris. */
const mondayDraft = (override: Partial<RoutineDraft> = {}): RoutineDraft => ({
  title: "Rapport hebdomadaire",
  description: "Prépare le rapport de la semaine.",
  officeId: "office-1",
  assignee: { kind: "agent", agentId: "agent-1" },
  schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
  timeZone: "Europe/Paris",
  ...override,
});

const NOW = utc(2025, 1, 1, 12); // mercredi
const make = (override: Partial<RoutineDraft> = {}, now = NOW): Routine => {
  const created = createRoutine({ id: "routine-1", now }, mondayDraft(override));
  if (!created.ok) throw new Error(created.error.message);
  return created.value;
};

describe("createRoutine", () => {
  it("crée une routine active dont la prochaine échéance est calculée", () => {
    const routine = make();
    expect(routine).toMatchObject({
      id: "routine-1",
      title: "Rapport hebdomadaire",
      status: "active",
      missedPolicy: "run_once",
      endsAt: null,
      startsAt: NOW,
      nextDueAt: utc(2025, 1, 6, 7),
      createdAt: NOW,
      updatedAt: NOW,
    });
  });

  it("rogne le titre et refuse un titre vide ou trop long", () => {
    expect(make({ title: "  Veille  " }).title).toBe("Veille");
    for (const title of ["", "   ", "x".repeat(201)]) {
      expect(createRoutine({ id: "r", now: NOW }, mondayDraft({ title }))).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "title" },
      });
    }
  });

  it("refuse une consigne trop longue", () => {
    expect(
      createRoutine({ id: "r", now: NOW }, mondayDraft({ description: "x".repeat(20_001) })),
    ).toMatchObject({ ok: false, error: { field: "description" } });
  });

  it("refuse un fuseau horaire inconnu", () => {
    expect(
      createRoutine({ id: "r", now: NOW }, mondayDraft({ timeZone: "Europe/Atlantis" })),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "timeZone" } });
  });

  it("refuse un planning invalide ou trop fréquent", () => {
    expect(
      createRoutine(
        { id: "r", now: NOW },
        mondayDraft({ schedule: { kind: "cron", expression: "* * * * *" } }),
      ),
    ).toMatchObject({ ok: false, error: { field: "schedule" } });
  });

  it("refuse une date de fin qui n'est pas postérieure au début", () => {
    for (const endsAt of [NOW, NOW - DAY]) {
      expect(createRoutine({ id: "r", now: NOW }, mondayDraft({ endsAt }))).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "endsAt" },
      });
    }
    expect(make({ endsAt: utc(2025, 6, 1) }).endsAt).toBe(utc(2025, 6, 1));
  });

  it("refuse une routine qui ne s'exécuterait jamais avant sa date de fin", () => {
    // Fin dimanche : le premier lundi est après.
    expect(
      createRoutine({ id: "r", now: NOW }, mondayDraft({ endsAt: utc(2025, 1, 5) })),
    ).toMatchObject({ ok: false, error: { field: "endsAt" } });
  });

  it("une exécution unique doit être dans le futur", () => {
    const once = (at: number) => mondayDraft({ schedule: { kind: "once", at } });
    expect(createRoutine({ id: "r", now: NOW }, once(NOW))).toMatchObject({
      ok: false,
      error: { field: "schedule" },
    });
    const routine = make(once(NOW + HOUR));
    expect(routine.nextDueAt).toBe(NOW + HOUR);
  });

  it("garde la politique « ignorer » demandée", () => {
    expect(make({ missedPolicy: "skip" }).missedPolicy).toBe("skip");
  });

  it("refuse un destinataire mal formé", () => {
    expect(
      createRoutine(
        { id: "r", now: NOW },
        mondayDraft({ assignee: { kind: "agent", agentId: "" } }),
      ),
    ).toMatchObject({ ok: false, error: { field: "assignee" } });
    expect(
      createRoutine(
        { id: "r", now: NOW },
        mondayDraft({ assignee: { kind: "workflow", workflowId: " " } }),
      ),
    ).toMatchObject({ ok: false, error: { field: "assignee" } });
    expect(make({ assignee: { kind: "ceo" } }).assignee).toEqual({ kind: "ceo" });
  });
});

describe("nextOccurrences", () => {
  it("donne les n prochaines exécutions après un instant (aperçu des trois prochaines)", () => {
    expect(nextOccurrences(make(), NOW, 3)).toEqual([
      utc(2025, 1, 6, 7),
      utc(2025, 1, 13, 7),
      utc(2025, 1, 20, 7),
    ]);
  });

  it("autour du passage à l'heure d'été : toujours 8:00 à Paris", () => {
    const routine = make({}, utc(2025, 3, 20));
    expect(nextOccurrences(routine, utc(2025, 3, 20), 3)).toEqual([
      utc(2025, 3, 24, 7), // CET
      utc(2025, 3, 31, 6), // CEST (changement le 30)
      utc(2025, 4, 7, 6),
    ]);
  });

  it("n'inclut pas les instants avant le début ni après la fin", () => {
    const routine = make({ endsAt: utc(2025, 1, 14) });
    expect(nextOccurrences(routine, 0, 10)).toEqual([utc(2025, 1, 6, 7), utc(2025, 1, 13, 7)]);
  });

  it("est vide pour une exécution unique passée", () => {
    const routine = make({ schedule: { kind: "once", at: NOW + HOUR } });
    expect(nextOccurrences(routine, NOW + HOUR, 3)).toEqual([]);
  });
});

describe("dueOccurrences", () => {
  it("rien avant l'échéance", () => {
    expect(dueOccurrences(make(), utc(2025, 1, 6, 6, 59))).toEqual([]);
  });

  it("l'échéance arrivée (à la minute près)", () => {
    expect(dueOccurrences(make(), utc(2025, 1, 6, 7))).toEqual([utc(2025, 1, 6, 7)]);
  });

  it("toutes les échéances manquées depuis la prochaine échéance connue, dans l'ordre", () => {
    expect(dueOccurrences(make(), utc(2025, 1, 21, 12))).toEqual([
      utc(2025, 1, 6, 7),
      utc(2025, 1, 13, 7),
      utc(2025, 1, 20, 7),
    ]);
  });

  it("rien pour une routine en pause ou terminée", () => {
    expect(dueOccurrences(pauseRoutine(make(), NOW + 1), utc(2025, 2, 1))).toEqual([]);
    expect(dueOccurrences({ ...make(), nextDueAt: null }, utc(2025, 2, 1))).toEqual([]);
  });
});

describe("pause, reprise et modification", () => {
  it("la reprise ne rattrape pas ce qui s'est passé pendant la pause", () => {
    const paused = pauseRoutine(make(), NOW + 1);
    expect(paused).toMatchObject({ status: "paused", updatedAt: NOW + 1 });
    const resumed = resumeRoutine(paused, utc(2025, 1, 20, 12));
    expect(resumed).toMatchObject({ status: "active", nextDueAt: utc(2025, 1, 27, 7) });
  });

  it("modifier le planning recalcule la prochaine échéance depuis maintenant", () => {
    const revised = reviseRoutine(
      make(),
      { schedule: { kind: "daily", time: { hour: 9, minute: 0 } } },
      utc(2025, 1, 2, 12),
    );
    expect(revised).toMatchObject({ ok: true, value: { nextDueAt: utc(2025, 1, 3, 8) } });
  });

  it("modifier le titre ne déplace pas la prochaine échéance", () => {
    const routine = make();
    const revised = reviseRoutine(routine, { title: "Autre" }, NOW + 5);
    expect(revised).toMatchObject({
      ok: true,
      value: { title: "Autre", nextDueAt: routine.nextDueAt, updatedAt: NOW + 5 },
    });
  });

  it("revalide l'ensemble (fuseau, planning, fin)", () => {
    expect(reviseRoutine(make(), { timeZone: "Nope/Nope" }, NOW + 1)).toMatchObject({
      ok: false,
      error: { field: "timeZone" },
    });
    expect(reviseRoutine(make(), { endsAt: NOW }, NOW + 1)).toMatchObject({
      ok: false,
      error: { field: "endsAt" },
    });
  });

  it("une date de fin retirée (null) rend la routine sans fin", () => {
    const withEnd = make({ endsAt: utc(2026, 1, 1) });
    expect(reviseRoutine(withEnd, { endsAt: null }, NOW + 1)).toMatchObject({
      ok: true,
      value: { endsAt: null },
    });
  });
});

describe("planMaterialization", () => {
  const routine = make(); // première échéance : lundi 6 janvier 7:00 UTC
  const due = utc(2025, 1, 6, 7);

  it("rien à faire avant l'échéance", () => {
    const plan = planMaterialization(routine, due - 1, "finished");
    expect(plan).toMatchObject({ run: null, skip: null });
    expect(plan.routine).toBe(routine);
  });

  it("une échéance à l'heure : une exécution, puis avance à la suivante", () => {
    const plan = planMaterialization(routine, due + 30_000, "finished");
    expect(plan.run).toEqual({ dueAt: due, caughtUp: false });
    expect(plan.skip).toBeNull();
    expect(plan.routine.nextDueAt).toBe(utc(2025, 1, 13, 7));
  });

  it("trois échéances manquées (ordinateur éteint) : une seule exécution, la plus récente", () => {
    const now = utc(2025, 1, 21, 12);
    const plan = planMaterialization(routine, now, "finished");
    expect(plan.run).toEqual({ dueAt: utc(2025, 1, 20, 7), caughtUp: true });
    expect(plan.skip).toBeNull();
    expect(plan.routine.nextDueAt).toBe(utc(2025, 1, 27, 7));
  });

  it("politique « ignorer » : aucune exécution, l'échéance sautée est tracée avec le nombre manqué", () => {
    const plan = planMaterialization(
      make({ missedPolicy: "skip" }),
      utc(2025, 1, 21, 12),
      "finished",
    );
    expect(plan.run).toBeNull();
    expect(plan.skip).toEqual({
      dueAt: utc(2025, 1, 20, 7),
      reason: "computer_off",
      missedCount: 3,
    });
    expect(plan.routine.nextDueAt).toBe(utc(2025, 1, 27, 7));
  });

  it("politique « ignorer » : une échéance qui vient d'arriver s'exécute normalement", () => {
    const plan = planMaterialization(
      make({ missedPolicy: "skip" }),
      due + ON_TIME_TOLERANCE_MS,
      "finished",
    );
    expect(plan.run).toEqual({ dueAt: due, caughtUp: false });
  });

  it("politique « ignorer » : au-delà de la tolérance, l'échéance est manquée", () => {
    const plan = planMaterialization(
      make({ missedPolicy: "skip" }),
      due + ON_TIME_TOLERANCE_MS + 1,
      "finished",
    );
    expect(plan.run).toBeNull();
    expect(plan.skip).toMatchObject({ reason: "computer_off", missedCount: 1 });
  });

  it("exécution précédente pas finie : rien n'est lancé, l'échéance est sautée et tracée", () => {
    const plan = planMaterialization(routine, due + 1000, "running");
    expect(plan.run).toBeNull();
    expect(plan.skip).toEqual({ dueAt: due, reason: "previous_running", missedCount: 1 });
    expect(plan.routine.nextDueAt).toBe(utc(2025, 1, 13, 7));
  });

  it("workflow précédent en pause : pas de nouvelle exécution, motif « previous_paused »", () => {
    const plan = planMaterialization(routine, due + 1000, "paused");
    expect(plan.run).toBeNull();
    expect(plan.skip).toEqual({ dueAt: due, reason: "previous_paused", missedCount: 1 });
    expect(plan.routine.nextDueAt).toBe(utc(2025, 1, 13, 7));
  });

  it("une exécution unique : elle se termine, plus d'échéance", () => {
    const once = make({ schedule: { kind: "once", at: NOW + HOUR } });
    const plan = planMaterialization(once, NOW + HOUR + 1000, "finished");
    expect(plan.run).toEqual({ dueAt: NOW + HOUR, caughtUp: false });
    expect(plan.routine.nextDueAt).toBeNull();
  });

  it("une routine en pause n'est jamais matérialisée", () => {
    const plan = planMaterialization(pauseRoutine(routine, NOW + 1), utc(2025, 2, 1), "finished");
    expect(plan).toMatchObject({ run: null, skip: null });
  });

  it("une très longue absence (toutes les 15 minutes pendant un an) reste une seule exécution", () => {
    const frequent = make({ schedule: { kind: "cron", expression: "*/15 * * * *" } });
    const plan = planMaterialization(frequent, NOW + 366 * DAY, "finished");
    expect(plan.run?.caughtUp).toBe(true);
    expect(plan.routine.nextDueAt).toBeGreaterThan(NOW + 366 * DAY);
    expect(plan.routine.nextDueAt! - (NOW + 366 * DAY)).toBeLessThanOrEqual(15 * 60_000);
  });
});

describe("isRoutineRunFinished", () => {
  it("à valider et validée : finie (l'agent a terminé, la validation est humaine)", () => {
    expect(isRoutineRunFinished(taskFixture({ status: "review" }))).toBe(true);
    expect(isRoutineRunFinished(taskFixture({ status: "done" }))).toBe(true);
  });

  it("backlog, à faire, en cours : pas finie", () => {
    for (const status of ["backlog", "todo", "in_progress"] as const) {
      expect(isRoutineRunFinished(taskFixture({ status }))).toBe(false);
    }
  });

  it("échouée (motif bloquant) : finie, sinon une routine serait bloquée à jamais", () => {
    expect(
      isRoutineRunFinished(
        taskFixture({
          status: "todo",
          failure: { kind: "failed", reason: "execution_error", message: "boom" },
        }),
      ),
    ).toBe(true);
  });

  it("une pause de limite d'utilisation n'est pas un échec : pas finie", () => {
    expect(
      isRoutineRunFinished(
        taskFixture({
          status: "todo",
          failure: { kind: "failed", reason: "usage_limit", message: "limite" },
        }),
      ),
    ).toBe(false);
  });
});

describe("routineTask", () => {
  const link = { routineId: "routine-1", dueAt: utc(2025, 1, 6, 7), manual: false };

  it("destinataire agent : tâche à faire chez l'agent, liée à la routine", () => {
    const task = routineTask({ id: "t1", now: 5 }, make(), link, agentFixture());
    expect(task).toMatchObject({
      ok: true,
      value: {
        id: "t1",
        title: "Rapport hebdomadaire",
        description: "Prépare le rapport de la semaine.",
        status: "todo",
        agentId: "agent-1",
        officeId: "office-1",
        routine: link,
      },
    });
  });

  it("destinataire workflow : tâche au backlog, sans agent (le workflow la prendra)", () => {
    const routine = make({ assignee: { kind: "workflow", workflowId: "wf" } });
    expect(routineTask({ id: "t1", now: 5 }, routine, link, null)).toMatchObject({
      ok: true,
      value: { status: "backlog", agentId: null, routine: link },
    });
  });

  it("refuse un agent d'un autre bureau", () => {
    expect(
      routineTask({ id: "t1", now: 5 }, make(), link, agentFixture({ officeId: "office-2" })),
    ).toMatchObject({ ok: false, error: { code: "agent_not_in_office" } });
  });
});

describe("routineLastResult", () => {
  const at = (dueAt: number, override = {}) =>
    taskFixture({
      routine: { routineId: "routine-1", dueAt, manual: false },
      ...override,
    });

  it("aucune exécution : null", () => {
    expect(routineLastResult(null, null)).toBeNull();
  });

  it("selon l'état de la dernière tâche", () => {
    expect(routineLastResult(at(10, { status: "done" }), null)).toEqual({
      kind: "validated",
      dueAt: 10,
    });
    expect(routineLastResult(at(10, { status: "review" }), null)?.kind).toBe("to_validate");
    expect(routineLastResult(at(10, { status: "in_progress" }), null)?.kind).toBe("running");
    expect(routineLastResult(at(10, { status: "todo" }), null)?.kind).toBe("running");
    expect(
      routineLastResult(
        at(10, {
          status: "todo",
          failure: { kind: "failed", reason: "execution_error", message: "x" },
        }),
        null,
      )?.kind,
    ).toBe("failed");
  });

  it("une échéance sautée plus récente que la dernière tâche l'emporte", () => {
    const skip = { dueAt: 20, reason: "computer_off" as const, missedCount: 2 };
    expect(routineLastResult(at(10, { status: "done" }), skip)).toEqual({
      kind: "skipped_computer_off",
      dueAt: 20,
    });
    expect(routineLastResult(at(30, { status: "done" }), skip)).toEqual({
      kind: "validated",
      dueAt: 30,
    });
    expect(
      routineLastResult(null, { dueAt: 5, reason: "previous_running", missedCount: 1 }),
    ).toEqual({ kind: "skipped_previous_running", dueAt: 5 });
  });
});

describe("fuseau canonique", () => {
  it("la création enregistre le nom canonique du fuseau", () => {
    expect(make({ timeZone: "europe/paris" }).timeZone).toBe("Europe/Paris");
  });

  it("la modification enregistre aussi le nom canonique", () => {
    expect(reviseRoutine(make(), { timeZone: "america/new_york" }, NOW + 1)).toMatchObject({
      ok: true,
      value: { timeZone: "America/New_York" },
    });
  });

  it("changer la casse du fuseau ne déplace pas la prochaine échéance", () => {
    const routine = make();
    expect(reviseRoutine(routine, { timeZone: "europe/paris" }, NOW + 1)).toMatchObject({
      ok: true,
      value: { nextDueAt: routine.nextDueAt },
    });
  });
});

describe("bornes de dates", () => {
  it("refuse une exécution unique ou une fin au-delà de l'horizon", () => {
    const tooFar = NOW + MAX_HORIZON_MS + 1;
    expect(
      createRoutine({ id: "r", now: NOW }, mondayDraft({ schedule: { kind: "once", at: tooFar } })),
    ).toMatchObject({ ok: false, error: { code: "invalid", field: "schedule" } });
    expect(createRoutine({ id: "r", now: NOW }, mondayDraft({ endsAt: tooFar }))).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "endsAt" },
    });
    expect(createRoutine({ id: "r", now: NOW }, mondayDraft({ endsAt: 9e15 }))).toMatchObject({
      ok: false,
      error: { field: "endsAt" },
    });
  });

  it("accepte la limite exacte", () => {
    const limit = NOW + MAX_HORIZON_MS;
    expect(make({ schedule: { kind: "once", at: limit } }).nextDueAt).toBe(limit);
    expect(make({ endsAt: limit }).endsAt).toBe(limit);
  });

  it("la modification applique les mêmes bornes", () => {
    expect(reviseRoutine(make(), { schedule: { kind: "once", at: 9e15 } }, NOW + 1)).toMatchObject({
      ok: false,
      error: { field: "schedule" },
    });
    expect(reviseRoutine(make(), { endsAt: 9e15 }, NOW + 1)).toMatchObject({
      ok: false,
      error: { field: "endsAt" },
    });
  });
});

describe("modification d'un planning identique", () => {
  it("l'ordre des clés (jsonb) ne recalcule pas la prochaine échéance", () => {
    const stored = {
      ...make(),
      // Relu de jsonb : clés dans un autre ordre ; échéance arrivée mais pas encore matérialisée.
      schedule: { time: { minute: 0, hour: 8 }, days: [1], kind: "weekly" } as Routine["schedule"],
      nextDueAt: utc(2025, 1, 6, 7),
    };
    const revised = reviseRoutine(
      stored,
      { schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } } },
      utc(2025, 1, 6, 9),
    );
    expect(revised).toMatchObject({ ok: true, value: { nextDueAt: utc(2025, 1, 6, 7) } });
  });

  it("un jour de plus change bien l'échéance", () => {
    const revised = reviseRoutine(
      make(),
      { schedule: { kind: "weekly", days: [1, 3], time: { hour: 8, minute: 0 } } },
      NOW + 1,
    );
    expect(revised).toMatchObject({ ok: true, value: { nextDueAt: utc(2025, 1, 6, 7) } });
  });
});
