import { describe, expect, it } from "vitest";
import { routineFixture } from "../../../testing/organisation-fixtures";
import { nextOccurrences } from "../domain/routine";
import { scheduleOccurrences } from "../domain/routine-schedule";
import {
  ROUTINE_MODE_CHOICES,
  SCHEDULE_CHOICES,
  WEEKDAY_CHOICES,
  checkRoutineForm,
  emptyRoutineForm,
  formFromRoutine,
  routineChanges,
  routinePreview,
  toggleDay,
  withScheduleKind,
  assigneeOptions,
  assigneeValue,
  withAssignee,
  withOffice,
  withEndChoice,
  previewAnnouncement,
  PREVIOUS_RUN_POLICY,
  ASSIGNEE_HINT,
  descriptionField,
  modeChangeNotice,
  routineMode,
  withMode,
  type RoutineFormContext,
  type RoutineFormValues,
} from "./routine-form-view";

const PARIS = "Europe/Paris";
// Jeudi 10 décembre 2026, 11:00 à Paris.
const NOW = Date.UTC(2026, 11, 10, 10, 0);
const agents = [
  { id: "agent-1", name: "Rose", role: "Développeuse", officeId: "office-1" },
  { id: "agent-2", name: "Basile", role: "Designer", officeId: "office-2" },
];
const context = (override: Partial<RoutineFormContext> = {}): RoutineFormContext => ({
  now: NOW,
  agents,
  ceoOfficeId: "office-ceo",
  existing: null,
  ...override,
});

/** Formulaire valide : « Rapport », chaque lundi à 8:00, confié à Rose. */
const form = (override: Partial<RoutineFormValues> = {}): RoutineFormValues => ({
  ...emptyRoutineForm({ now: NOW, timeZone: PARIS, officeId: "office-1" }),
  title: "Rapport",
  description: "Prépare le rapport.",
  agentId: "agent-1",
  ...override,
});

describe("choix du formulaire : vocabulaire", () => {
  it("propose les cinq plannings sans jamais écrire « cron » hors du réglage avancé", () => {
    expect(SCHEDULE_CHOICES.map((choice) => choice.value)).toEqual([
      "once",
      "daily",
      "weekly",
      "monthly",
      "cron",
    ]);
    const labels = SCHEDULE_CHOICES.map((choice) => choice.label);
    expect(labels).toEqual(["Une fois", "Chaque jour", "Chaque semaine", "Chaque mois", "Avancé"]);
    expect(labels.join(" ").toLowerCase()).not.toContain("cron");
  });

  it("demande d'abord ce que doit faire la routine : une tâche ou un workflow", () => {
    expect(ROUTINE_MODE_CHOICES).toEqual([
      {
        value: "task",
        label: "Confier une tâche",
        detail: "Un agent ou le CEO exécute la consigne.",
      },
      {
        value: "workflow",
        label: "Lancer un workflow",
        detail: "Plusieurs agents enchaînent des étapes.",
      },
    ]);
  });

  it("range les jours du lundi au dimanche, avec l'indice du planning (0 = dimanche)", () => {
    expect(WEEKDAY_CHOICES.map((day) => [day.value, day.label])).toEqual([
      [1, "Lun."],
      [2, "Mar."],
      [3, "Mer."],
      [4, "Jeu."],
      [5, "Ven."],
      [6, "Sam."],
      [0, "Dim."],
    ]);
    expect(WEEKDAY_CHOICES[0]?.name).toBe("lundi");
  });
});

describe("emptyRoutineForm : valeurs proposées", () => {
  it("propose « chaque lundi à 8:00 », dans le fuseau donné, sans fin", () => {
    const values = emptyRoutineForm({ now: NOW, timeZone: "America/New_York", officeId: "o" });
    expect(values).toMatchObject({
      scheduleKind: "weekly",
      days: [1],
      time: "08:00",
      timeZone: "America/New_York",
      endDate: "",
      missedPolicy: "run_once",
      assignee: "agent",
      officeId: "o",
    });
  });

  it("propose la date de demain, dans le fuseau, pour « Une fois »", () => {
    expect(emptyRoutineForm({ now: NOW, timeZone: PARIS, officeId: "o" }).date).toBe("2026-12-11");
    // 23:30 UTC le 10 : il est déjà le 11 à Paris, donc demain = le 12.
    const late = Date.UTC(2026, 11, 10, 23, 30);
    expect(emptyRoutineForm({ now: late, timeZone: PARIS, officeId: "o" }).date).toBe("2026-12-12");
  });
});

describe("toggleDay", () => {
  it("ajoute un jour absent et retire un jour présent", () => {
    expect(toggleDay([1], 3)).toEqual([1, 3]);
    expect(toggleDay([1, 3], 1)).toEqual([3]);
    expect(toggleDay([3, 1], 5)).toEqual([1, 3, 5]);
  });
});

describe("checkRoutineForm : saisie → demande, avec les règles du domaine", () => {
  it("chaque lundi à 8:00 pour un agent : la demande n'envoie pas le bureau", () => {
    const checked = checkRoutineForm(form(), context());
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.value.request).toEqual({
      title: "Rapport",
      description: "Prépare le rapport.",
      assignee: { kind: "agent", agentId: "agent-1" },
      schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
      timeZone: PARIS,
      endsAt: null,
      missedPolicy: "run_once",
    });
    // La routine validée a la prochaine échéance du domaine : lundi 14 décembre 8:00 Paris.
    expect(checked.value.routine.nextDueAt).toBe(Date.UTC(2026, 11, 14, 7, 0));
  });

  it("confie au CEO : pas d'agent à choisir", () => {
    const checked = checkRoutineForm(form({ assignee: "ceo", agentId: "" }), context());
    expect(checked.ok && checked.value.request.assignee).toEqual({ kind: "ceo" });
  });

  it("confie à un workflow : le bureau est envoyé", () => {
    const checked = checkRoutineForm(
      form({ assignee: "workflow", workflowId: "dev-reviewed", officeId: "office-2" }),
      context(),
    );
    expect(checked.ok && checked.value.request).toMatchObject({
      assignee: { kind: "workflow", workflowId: "dev-reviewed" },
      officeId: "office-2",
    });
  });

  it("une fois : la date et l'heure sont lues dans le fuseau de la routine", () => {
    const checked = checkRoutineForm(
      form({ scheduleKind: "once", date: "2026-12-14", time: "09:30" }),
      context(),
    );
    expect(checked.ok && checked.value.request.schedule).toEqual({
      kind: "once",
      at: Date.UTC(2026, 11, 14, 8, 30),
    });
  });

  it("chaque jour, chaque mois et avancé", () => {
    const daily = checkRoutineForm(form({ scheduleKind: "daily", time: "18:05" }), context());
    expect(daily.ok && daily.value.request.schedule).toEqual({
      kind: "daily",
      time: { hour: 18, minute: 5 },
    });
    const monthly = checkRoutineForm(
      form({ scheduleKind: "monthly", dayOfMonth: "31" }),
      context(),
    );
    expect(monthly.ok && monthly.value.request.schedule).toEqual({
      kind: "monthly",
      dayOfMonth: 31,
      time: { hour: 8, minute: 0 },
    });
    const cron = checkRoutineForm(form({ scheduleKind: "cron", cron: "0 9 * * 1-5" }), context());
    expect(cron.ok && cron.value.request.schedule).toEqual({
      kind: "cron",
      expression: "0 9 * * 1-5",
    });
  });

  it("la date de fin est le soir du jour choisi, dans le fuseau", () => {
    const checked = checkRoutineForm(form({ endDate: "2027-06-30" }), context());
    // 23:59 à Paris (UTC+2 en été) = 21:59 UTC.
    expect(checked.ok && checked.value.request.endsAt).toBe(Date.UTC(2027, 5, 30, 21, 59));
  });

  it("refuse un titre vide avec le message du domaine", () => {
    expect(checkRoutineForm(form({ title: " " }), context())).toEqual({
      ok: false,
      error: { title: "Le titre doit contenir de 1 à 200 caractères." },
    });
  });

  it("demande l'agent, l'heure, la date et au moins un jour", () => {
    const missing = (values: Partial<RoutineFormValues>) => {
      const checked = checkRoutineForm(form(values), context());
      return checked.ok ? null : checked.error;
    };
    expect(missing({ agentId: "" })).toEqual({
      assignee: "Choisissez l'agent à qui confier la routine.",
    });
    expect(missing({ time: "" })).toEqual({ schedule: "Choisissez l'heure de l'exécution." });
    expect(missing({ days: [] })).toEqual({
      schedule: "Choisissez au moins un jour de la semaine.",
    });
    expect(missing({ scheduleKind: "once", date: "" })).toEqual({
      schedule: "Choisissez la date de l'exécution.",
    });
    expect(missing({ scheduleKind: "monthly", dayOfMonth: "" })).toEqual({
      schedule: "Choisissez le jour du mois (de 1 à 31).",
    });
    expect(missing({ assignee: "workflow", workflowId: "" })).toEqual({
      assignee: "Choisissez le workflow à lancer.",
    });
    expect(missing({ assignee: "workflow", workflowId: "w", officeId: "" })).toEqual({
      officeId: "Choisissez le bureau où créer les tâches du workflow.",
    });
  });

  it("reporte les refus du domaine sur le champ concerné", () => {
    const failure = (values: Partial<RoutineFormValues>) => {
      const checked = checkRoutineForm(form(values), context());
      return checked.ok ? null : checked.error;
    };
    expect(failure({ scheduleKind: "once", date: "2026-12-09", time: "09:00" })).toEqual({
      schedule: "La date d'exécution doit être dans le futur.",
    });
    expect(failure({ scheduleKind: "cron", cron: "* * * * *" })?.schedule).toContain("15 minutes");
    expect(failure({ timeZone: "Mars/Phobos" })?.timeZone).toContain("Fuseau horaire inconnu");
    expect(failure({ endDate: "2026-12-01" })?.endsAt).toContain("postérieure");
  });
});

describe("routineChanges : ne modifier que ce qui a changé", () => {
  const existing = routineFixture({
    schedule: { kind: "once", at: Date.UTC(2026, 11, 1, 8, 0) },
    status: "active",
  });
  const values = () => formFromRoutine(existing);

  it("un formulaire inchangé ne demande rien (une exécution unique passée reste modifiable)", () => {
    const checked = checkRoutineForm(values(), context({ existing, agents }));
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(routineChanges(existing, checked.value.request)).toEqual({});
  });

  it("ne renvoie que le titre quand seul le titre change", () => {
    const checked = checkRoutineForm(
      { ...values(), title: "Nouveau titre" },
      context({ existing }),
    );
    expect(checked.ok && routineChanges(existing, checked.value.request)).toEqual({
      title: "Nouveau titre",
    });
  });

  it("efface la fin avec null et change le planning en entier", () => {
    const ending = routineFixture({ endsAt: Date.UTC(2027, 0, 31, 22, 59) });
    const cleared = checkRoutineForm(
      { ...formFromRoutine(ending), endDate: "" },
      context({ existing: ending }),
    );
    expect(cleared.ok && routineChanges(ending, cleared.value.request)).toEqual({ endsAt: null });
    const daily = checkRoutineForm(
      { ...formFromRoutine(ending), scheduleKind: "daily" },
      context({ existing: ending }),
    );
    expect(daily.ok && routineChanges(ending, daily.value.request)).toEqual({
      schedule: { kind: "daily", time: { hour: 8, minute: 0 } },
    });
  });
});

describe("formFromRoutine : relire une routine", () => {
  it("restitue le planning, le fuseau, la fin et le destinataire", () => {
    const routine = routineFixture({
      schedule: { kind: "weekly", days: [1, 3, 5], time: { hour: 9, minute: 5 } },
      endsAt: Date.UTC(2027, 0, 31, 22, 59),
      missedPolicy: "skip",
      assignee: { kind: "workflow", workflowId: "dev-reviewed" },
    });
    expect(formFromRoutine(routine)).toMatchObject({
      title: "Rapport hebdomadaire",
      scheduleKind: "weekly",
      days: [1, 3, 5],
      time: "09:05",
      timeZone: "Europe/Paris",
      endDate: "2027-01-31",
      missedPolicy: "skip",
      assignee: "workflow",
      workflowId: "dev-reviewed",
      officeId: "office-1",
    });
  });

  it("relit une exécution unique à l'heure murale du fuseau", () => {
    const routine = routineFixture({
      schedule: { kind: "once", at: Date.UTC(2026, 11, 14, 8, 30) },
    });
    expect(formFromRoutine(routine)).toMatchObject({
      scheduleKind: "once",
      date: "2026-12-14",
      time: "09:30",
    });
  });

  it("relit une expression avancée et un destinataire CEO ou agent", () => {
    const cron = routineFixture({
      schedule: { kind: "cron", expression: "0 9 * * 1-5" },
      assignee: { kind: "ceo" },
    });
    expect(formFromRoutine(cron)).toMatchObject({
      scheduleKind: "cron",
      cron: "0 9 * * 1-5",
      assignee: "ceo",
    });
    expect(formFromRoutine(routineFixture())).toMatchObject({
      assignee: "agent",
      agentId: "agent-1",
    });
  });
});

describe("routinePreview : les prochaines exécutions pendant le réglage", () => {
  it("affiche les trois prochaines exécutions, celles du domaine", () => {
    const preview = routinePreview(form(), context());
    expect(preview.status).toBe("ready");
    if (preview.status !== "ready") return;
    const expected = scheduleOccurrences(
      { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
      PARIS,
      NOW,
      3,
      null,
    );
    expect(preview.runs.map((run) => run.at)).toEqual(expected);
    expect(preview.runs.map((run) => run.label)).toEqual([
      "lundi 14 décembre à 8:00",
      "lundi 21 décembre à 8:00",
      "lundi 28 décembre à 8:00",
    ]);
    expect(preview.summary).toBe("Chaque lundi à 8:00");
    expect(preview.approximateTime).toBe("vers 8:00");
  });

  it("n'attend pas le titre ni le destinataire : seul le planning compte", () => {
    const preview = routinePreview(form({ title: "", agentId: "" }), context());
    expect(preview.status).toBe("ready");
  });

  it("une seule exécution pour « Une fois », dans le fuseau choisi", () => {
    const preview = routinePreview(
      form({
        scheduleKind: "once",
        date: "2026-12-14",
        time: "09:30",
        timeZone: "America/New_York",
      }),
      context(),
    );
    expect(preview.status === "ready" && preview.runs.map((run) => run.label)).toEqual([
      "lundi 14 décembre à 9:30",
    ]);
  });

  it("dit ce qui manque quand le planning est incomplet ou refusé", () => {
    expect(routinePreview(form({ days: [] }), context())).toEqual({
      status: "incomplete",
      message: "Choisissez au moins un jour de la semaine.",
    });
    const tooOften = routinePreview(form({ scheduleKind: "cron", cron: "* * * * *" }), context());
    expect(tooOften.status).toBe("incomplete");
  });

  it("s'arrête à la date de fin", () => {
    const preview = routinePreview(form({ endDate: "2026-12-20" }), context());
    expect(preview.status === "ready" && preview.runs.map((run) => run.label)).toEqual([
      "lundi 14 décembre à 8:00",
    ]);
  });

  it("une routine existante garde son aperçu même si son exécution unique est passée", () => {
    const existing = routineFixture({
      schedule: { kind: "once", at: Date.UTC(2026, 11, 1, 8, 0) },
    });
    expect(routinePreview(formFromRoutine(existing), context({ existing })).status).toBe("ready");
  });

  describe("changement d'heure : l'aperçu est celui du domaine (critère d'acceptation)", () => {
    it("passage à l'heure d'été (Paris, 28 mars 2027) : 2:30 n'existe pas, l'exécution a lieu à 3:00", () => {
      const now = Date.UTC(2027, 2, 26, 12, 0);
      const values = form({ scheduleKind: "daily", time: "02:30" });
      const preview = routinePreview(values, context({ now }));
      expect(preview.status).toBe("ready");
      if (preview.status !== "ready") return;
      const expected = scheduleOccurrences(
        { kind: "daily", time: { hour: 2, minute: 30 } },
        PARIS,
        now,
        3,
        null,
      );
      expect(preview.runs.map((run) => run.at)).toEqual(expected);
      expect(preview.runs.map((run) => run.label)).toEqual([
        "samedi 27 mars à 2:30",
        "dimanche 28 mars à 3:00",
        "lundi 29 mars à 2:30",
      ]);
    });

    it("retour à l'heure d'hiver (Paris, 31 octobre 2027) : 2:30 existe deux fois, une seule exécution", () => {
      const now = Date.UTC(2027, 9, 29, 12, 0);
      const preview = routinePreview(
        form({ scheduleKind: "daily", time: "02:30" }),
        context({ now }),
      );
      expect(preview.status).toBe("ready");
      if (preview.status !== "ready") return;
      expect(preview.runs.map((run) => run.label)).toEqual([
        "samedi 30 octobre à 2:30",
        "dimanche 31 octobre à 2:30",
        "lundi 1er novembre à 2:30",
      ]);
      // Première occurrence de 2:30 le 31 (heure d'été, 00:30 UTC), puis l'heure d'hiver.
      expect(preview.runs.map((run) => run.at)).toEqual([
        Date.UTC(2027, 9, 30, 0, 30),
        Date.UTC(2027, 9, 31, 0, 30),
        Date.UTC(2027, 10, 1, 1, 30),
      ]);
    });

    it("« chaque lundi à 8:00 » reste à 8:00 de part et d'autre du changement d'heure", () => {
      const now = Date.UTC(2027, 2, 20, 12, 0);
      const preview = routinePreview(form(), context({ now }));
      expect(preview.status === "ready" && preview.runs.map((run) => run.label)).toEqual([
        "lundi 22 mars à 8:00",
        "lundi 29 mars à 8:00",
        "lundi 5 avril à 8:00",
      ]);
      // 7 jours = 168 h, sauf à travers le changement d'heure : 167 h.
      if (preview.status !== "ready") return;
      expect((preview.runs[1]!.at - preview.runs[0]!.at) / 3_600_000).toBe(167);
    });

    it("la routine validée (createRoutine) donne les mêmes échéances que l'aperçu", () => {
      const now = Date.UTC(2027, 2, 26, 12, 0);
      const values = form({ scheduleKind: "daily", time: "02:30" });
      const checked = checkRoutineForm(values, context({ now }));
      const preview = routinePreview(values, context({ now }));
      expect(checked.ok && preview.status === "ready").toBe(true);
      if (!checked.ok || preview.status !== "ready") return;
      expect(preview.runs.map((run) => run.at)).toEqual(
        nextOccurrences(checked.value.routine, now, 3),
      );
    });
  });

  describe("coût", () => {
    const costOf = (values: Partial<RoutineFormValues>) => {
      const preview = routinePreview(form(values), context());
      return preview.status === "ready" ? preview.cost : null;
    };

    it("estime les exécutions par semaine", () => {
      expect(costOf({})).toEqual({ text: "Environ 1 exécution par semaine.", alert: null });
      expect(costOf({ scheduleKind: "daily" })).toEqual({
        text: "Environ 7 exécutions par semaine.",
        alert: null,
      });
      expect(costOf({ scheduleKind: "monthly", dayOfMonth: "1" })?.text).toBe(
        "Moins d'une exécution par semaine.",
      );
      expect(costOf({ scheduleKind: "once", date: "2026-12-14" })?.text).toBe(
        "Une seule exécution.",
      );
    });

    it("alerte au-delà d'une exécution par heure, sans parler de tokens", () => {
      const cost = costOf({ scheduleKind: "cron", cron: "*/15 * * * *" });
      expect(cost?.alert).toBe(
        "Plus d'une exécution par heure : chacune consomme des crédits Claude. Espacez-les si ce n'est pas voulu.",
      );
      expect(cost?.text).toBe("Environ 672 exécutions par semaine.");
      expect(JSON.stringify(cost).toLowerCase()).not.toContain("token");
    });

    it("une exécution par heure exactement ne déclenche pas l'alerte", () => {
      expect(costOf({ scheduleKind: "cron", cron: "0 * * * *" })?.alert).toBeNull();
    });
  });
});

describe("withScheduleKind : changer de planning", () => {
  it("« Une fois » propose demain quand aucune date n'est saisie", () => {
    const weekly = form({ date: "" });
    expect(withScheduleKind(weekly, "once", NOW)).toMatchObject({
      scheduleKind: "once",
      date: "2026-12-11",
    });
  });

  it("garde la date déjà saisie et ne touche pas aux autres champs", () => {
    const values = form({ date: "2027-01-05", title: "Rapport" });
    expect(withScheduleKind(values, "once", NOW)).toMatchObject({
      date: "2027-01-05",
      title: "Rapport",
    });
    expect(withScheduleKind(values, "daily", NOW)).toMatchObject({
      scheduleKind: "daily",
      days: [1],
    });
  });
});

describe("choix « une tâche » ou « un workflow » (#235)", () => {
  it("se déduit du destinataire, donc se restaure à l'édition", () => {
    expect(routineMode(form())).toBe("task");
    expect(routineMode(form({ assignee: "ceo" }))).toBe("task");
    const existing = routineFixture({ assignee: { kind: "workflow", workflowId: "dev" } });
    expect(routineMode(formFromRoutine(existing))).toBe("workflow");
  });

  it("changer de mode ne vide que le destinataire", () => {
    const task = form({ scheduleKind: "monthly", dayOfMonth: "12", endDate: "2027-01-05" });
    const workflow = withMode(task, "workflow");
    expect(workflow).toEqual({ ...task, assignee: "workflow", agentId: "", workflowId: "" });
    expect(withMode({ ...workflow, workflowId: "dev" }, "task")).toEqual({
      ...task,
      assignee: "agent",
      agentId: "",
      workflowId: "",
    });
  });

  it("rechoisir le même mode ne perd pas le destinataire", () => {
    const ceo = form({ assignee: "ceo" });
    expect(withMode(ceo, "task")).toBe(ceo);
  });

  it("dit ce qui est conservé et ce qu'il reste à choisir", () => {
    expect(modeChangeNotice("workflow")).toBe(
      "Le titre, la consigne et le planning sont conservés. Choisissez le workflow à lancer.",
    );
    expect(modeChangeNotice("task")).toContain("Choisissez à qui confier la tâche.");
  });

  it("présente la consigne comme donnée à chaque étape d'un workflow", () => {
    expect(descriptionField("workflow").label).toBe("Consigne donnée à chaque étape");
    expect(descriptionField("task").label).toBe("Ce qu'il faut faire à chaque exécution");
  });

  it("refuse d'enregistrer un workflow à réparer ou disparu, sur le champ du destinataire", () => {
    const problem = { title: "À réparer", message: "…", block: "Réparez d'abord l'étape 2." };
    const option = { id: "dev", name: "Dév", builtin: false, steps: [], problem };
    const values = form({ assignee: "workflow", workflowId: "dev" });
    const check = (workflows: RoutineFormContext["workflows"], id = "dev") =>
      checkRoutineForm({ ...values, workflowId: id }, context({ workflows }));
    expect(check([option])).toEqual({
      ok: false,
      error: { assignee: "Réparez d'abord l'étape 2." },
    });
    expect(check([option], "parti")).toEqual({
      ok: false,
      error: { assignee: "Ce workflow n'existe plus : choisissez-en un autre." },
    });
    expect(check([{ ...option, problem: null }]).ok).toBe(true);
    // Liste pas encore chargée : le serveur reste l'autorité.
    expect(check(null).ok).toBe(true);
  });
});

describe("« Confier à » : les agents du bureau, puis le CEO", () => {
  const people = [
    { id: "agent-1", name: "Rose", role: "Développeuse", officeId: "office-1" },
    { id: "agent-2", name: "Basile", role: "Designer", officeId: "office-2" },
    { id: "agent-3", name: "Camille", role: "", officeId: "office-1" },
  ];

  it("propose d'abord les agents du bureau choisi, puis le CEO, jamais un workflow", () => {
    const options = assigneeOptions(form({ officeId: "office-1" }), people, true);
    expect(options).toEqual([
      { value: "agent:agent-1", label: "Rose · Développeuse" },
      { value: "agent:agent-3", label: "Camille" },
      { value: "ceo", label: "Le CEO" },
    ]);
  });

  it("sans CEO dans l'entreprise, l'option n'est pas proposée", () => {
    const options = assigneeOptions(form({ officeId: "office-1" }), people, false);
    expect(options.map((option) => option.value)).not.toContain("ceo");
  });

  it("lit et applique la valeur choisie", () => {
    expect(assigneeValue(form({ agentId: "agent-1" }))).toBe("agent:agent-1");
    expect(assigneeValue(form({ agentId: "" }))).toBe("");
    expect(assigneeValue(form({ assignee: "ceo" }))).toBe("ceo");
    expect(withAssignee(form(), "ceo")).toMatchObject({ assignee: "ceo", agentId: "" });
    expect(withAssignee(form({ assignee: "ceo" }), "agent:agent-3")).toMatchObject({
      assignee: "agent",
      agentId: "agent-3",
    });
    expect(withAssignee(form({ agentId: "agent-1" }), "")).toMatchObject({
      assignee: "agent",
      agentId: "",
    });
  });

  it("changer de bureau retire l'agent qui n'y travaille pas", () => {
    expect(withOffice(form({ agentId: "agent-1" }), "office-2", people)).toMatchObject({
      officeId: "office-2",
      agentId: "",
    });
    expect(withOffice(form({ agentId: "agent-1" }), "office-1", people).agentId).toBe("agent-1");
    expect(withOffice(form({ assignee: "ceo" }), "office-2", people).assignee).toBe("ceo");
  });

  it("dit d'où viennent les choix", () => {
    expect(ASSIGNEE_HINT).toBe("Les agents du bureau choisi, ou le CEO.");
  });
});

describe("« Jusqu'à » : sans fin, ou une date", () => {
  it("« Sans fin » efface la date ; « Une date » propose un mois plus tard", () => {
    expect(withEndChoice(form({ endDate: "2027-01-31" }), "never", NOW).endDate).toBe("");
    expect(withEndChoice(form(), "date", NOW).endDate).toBe("2027-01-10");
    expect(withEndChoice(form({ endDate: "2027-03-01" }), "date", NOW).endDate).toBe("2027-03-01");
  });
});

describe("« Si la précédente n'est pas finie » : information, pas un réglage", () => {
  it("seule option de la première version, recommandée", () => {
    expect(PREVIOUS_RUN_POLICY).toEqual({
      legend: "Si la précédente n'est pas finie",
      label: "Ne pas en lancer une nouvelle",
      badge: "Recommandé",
    });
  });
});

describe("previewAnnouncement : ce que le lecteur d'écran annonce", () => {
  it("le résumé et la prochaine exécution seulement, pas toute la liste", () => {
    const preview = routinePreview(form(), context());
    expect(previewAnnouncement(preview)).toBe(
      "Chaque lundi à 8:00, vers 8:00. Prochaine exécution : lundi 14 décembre à 8:00.",
    );
  });

  it("dit ce qui manque quand le réglage est incomplet", () => {
    expect(previewAnnouncement(routinePreview(form({ days: [] }), context()))).toBe(
      "Choisissez au moins un jour de la semaine.",
    );
  });
});
