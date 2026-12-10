import { describe, expect, it } from "vitest";
import { routineListingFixture } from "../../../testing/organisation-fixtures";
import {
  COMPUTER_NOTICE,
  routineCards,
  routineCardLabel,
  routinesButton,
  upsertRoutine,
  removeRoutine,
} from "./routine-list-view";

// Jeudi 10 décembre 2026, 11:00 à Paris.
const NOW = Date.UTC(2026, 11, 10, 10, 0);
const names = {
  agents: { "agent-1": "Rose", "agent-2": "Basile" },
  offices: { "office-1": "Studio Web", "office-2": "Équipe Data" },
  workflows: { "dev-reviewed": "Développement relu" },
};
const monday = Date.UTC(2026, 11, 14, 7, 0);
const cards = (list: Parameters<typeof routineCards>[0]) => routineCards(list, names, NOW);

describe("COMPUTER_NOTICE : où s'exécutent les routines", () => {
  it("dit que l'ordinateur doit être allumé, avec Open Space ouvert ou l'application de bureau", () => {
    expect(COMPUTER_NOTICE).toContain("sur votre ordinateur");
    expect(COMPUTER_NOTICE).toContain("allumé");
    expect(COMPUTER_NOTICE).toContain("Open Space ouvert");
    expect(COMPUTER_NOTICE).toContain("application de bureau en arrière-plan");
    expect(COMPUTER_NOTICE).toContain("vers 8:00");
  });
});

describe("routinesButton : le bouton du tableau des tâches", () => {
  it("affiche « ↻ Routines · 3 », le nom accessible sans la flèche décorative", () => {
    expect(routinesButton(3)).toEqual({ text: "↻ Routines · 3", label: "Routines · 3" });
    expect(routinesButton(0)).toEqual({ text: "↻ Routines", label: "Routines" });
    expect(routinesButton(1).label).toBe("Routines · 1");
  });
});

describe("routineCards : la liste des routines", () => {
  it("montre le résumé, « vers 8:00 », le destinataire, le bureau et la prochaine exécution", () => {
    const [card] = cards([routineListingFixture({ nextRuns: [monday] })]);
    expect(card).toMatchObject({
      id: "routine-1",
      title: "Rapport hebdomadaire",
      summary: "Chaque lundi à 8:00",
      approximateTime: "vers 8:00",
      assignee: "Confiée à Rose",
      officeName: "Studio Web",
      active: true,
      nextRun: "Prochaine exécution : lundi 14 décembre à 8:00",
      lastResult: null,
      lastResultText: "Aucune exécution pour l'instant.",
    });
  });

  it("nomme le CEO, un workflow, ou dit qu'il a disparu", () => {
    const [ceo, workflow, gone] = cards([
      routineListingFixture({ id: "a", assignee: { kind: "ceo" } }),
      routineListingFixture({
        id: "b",
        assignee: { kind: "workflow", workflowId: "dev-reviewed" },
      }),
      routineListingFixture({ id: "c", assignee: { kind: "agent", agentId: "parti" } }),
    ]);
    expect(ceo?.assignee).toBe("Confiée au CEO");
    expect(workflow?.assignee).toBe("Confiée au workflow « Développement relu »");
    expect(gone?.assignee).toBe("Confiée à un agent qui n'est plus là");
  });

  it("une routine en pause le dit, sans prochaine exécution", () => {
    const [card] = cards([routineListingFixture({ status: "paused", nextRuns: [] })]);
    expect(card).toMatchObject({
      active: false,
      nextRun: "En pause : aucune exécution tant qu'elle n'est pas reprise.",
    });
  });

  it("une routine terminée le dit", () => {
    const [card] = cards([routineListingFixture({ nextRuns: [], nextDueAt: null })]);
    expect(card?.nextRun).toBe("Terminée : aucune exécution à venir.");
  });

  it("n'écrit « cron » que dans le réglage avancé", () => {
    const [card] = cards([
      routineListingFixture({
        schedule: { kind: "cron", expression: "0 9 * * 1-5" },
        summary: "Expression cron : 0 9 * * 1-5",
        approximateTime: null,
      }),
    ]);
    expect(card?.summary).toBe("Réglage avancé : 0 9 * * 1-5");
    expect(card?.approximateTime).toBeNull();
  });

  it("dit le dernier résultat : validée, à valider, ignorée car l'ordinateur était éteint", () => {
    const last = (
      kind: NonNullable<ReturnType<typeof routineListingFixture>["lastResult"]>["kind"],
    ) =>
      cards([
        routineListingFixture({ lastResult: { kind, dueAt: Date.UTC(2026, 11, 7, 7, 0) } }),
      ])[0]!;
    expect(last("validated")).toMatchObject({
      lastResultText: "Dernière exécution : validée (lundi 7 décembre à 8:00)",
      lastResult: { tone: "good" },
    });
    expect(last("to_validate")).toMatchObject({
      lastResultText: "Dernière exécution : à valider (lundi 7 décembre à 8:00)",
      lastResult: { tone: "waiting" },
    });
    expect(last("running").lastResultText).toBe(
      "Dernière exécution : en cours (lundi 7 décembre à 8:00)",
    );
    expect(last("failed")).toMatchObject({
      lastResultText: "Dernière exécution : en échec (lundi 7 décembre à 8:00)",
      lastResult: { tone: "bad" },
    });
    expect(last("skipped_computer_off")).toMatchObject({
      lastResultText: "Ignorée car l'ordinateur était éteint (lundi 7 décembre à 8:00)",
      lastResult: { tone: "warning" },
    });
    expect(last("skipped_previous_running").lastResultText).toBe(
      "Ignorée car l'exécution précédente n'était pas finie (lundi 7 décembre à 8:00)",
    );
    expect(last("skipped_assignee_unavailable").lastResultText).toBe(
      "Ignorée car le destinataire n'est plus disponible (lundi 7 décembre à 8:00)",
    );
  });

  it("estime le coût et alerte au-delà d'une exécution par heure", () => {
    const [cheap, costly] = cards([
      routineListingFixture({ id: "a", runsPerWeek: 1 }),
      routineListingFixture({ id: "b", runsPerWeek: 672, costly: true }),
    ]);
    expect(cheap?.cost).toEqual({ text: "Environ 1 exécution par semaine.", alert: null });
    expect(costly?.cost.text).toBe("Environ 672 exécutions par semaine.");
    expect(costly?.cost.alert).toContain("Plus d'une exécution par heure");
  });

  it("donne l'étiquette du fuseau, de la fin et de la politique quand l'ordinateur était éteint", () => {
    const [plain, ending, skipping] = cards([
      routineListingFixture({ id: "a" }),
      routineListingFixture({ id: "b", endsAt: Date.UTC(2027, 0, 31, 22, 59) }),
      routineListingFixture({ id: "c", missedPolicy: "skip" }),
    ]);
    expect(plain?.details).toEqual(["Fuseau : Europe/Paris"]);
    expect(ending?.details).toContain("Jusqu'au dimanche 31 janvier 2027");
    expect(skipping?.details).toContain("Si l'ordinateur est éteint : ignorée");
  });

  it("les routines actives d'abord, par prochaine exécution, puis les routines en pause", () => {
    const list = cards([
      routineListingFixture({ id: "pause", status: "paused", nextDueAt: monday }),
      routineListingFixture({ id: "tard", nextDueAt: monday + 86_400_000 }),
      routineListingFixture({ id: "fini", nextDueAt: null }),
      routineListingFixture({ id: "tot", nextDueAt: monday }),
    ]);
    expect(list.map((card) => card.id)).toEqual(["tot", "tard", "fini", "pause"]);
  });

  it("nomme l'interrupteur et les boutons avec le titre de la routine", () => {
    const [card] = cards([routineListingFixture()]);
    expect(card?.labels).toEqual({
      switch: "Routine « Rapport hebdomadaire » active",
      edit: "Modifier « Rapport hebdomadaire »",
      history: "Historique de « Rapport hebdomadaire »",
    });
  });
});

describe("routineCardLabel : sur la carte d'une tâche", () => {
  const link = { routineId: "routine-1", dueAt: monday, manual: false };

  it("dit « Routine · chaque lundi à 8:00 »", () => {
    expect(routineCardLabel(link, routineListingFixture())).toBe("Routine · chaque lundi à 8:00");
  });

  it("abrège un planning de plusieurs jours", () => {
    const listing = routineListingFixture({ summary: "Lun., mer., ven. à 9:00" });
    expect(routineCardLabel(link, listing)).toBe("Routine · lun., mer., ven. à 9:00");
  });

  it("une exécution lancée à la main le dit", () => {
    expect(routineCardLabel({ ...link, manual: true }, routineListingFixture())).toBe(
      "Routine · lancée à la main",
    );
  });

  it("un planning avancé n'écrit pas « cron »", () => {
    const listing = routineListingFixture({
      schedule: { kind: "cron", expression: "0 9 * * 1-5" },
      summary: "Expression cron : 0 9 * * 1-5",
    });
    expect(routineCardLabel(link, listing)).toBe("Routine · réglage avancé");
  });

  it("sans la routine sous la main, reste « Routine »", () => {
    expect(routineCardLabel(link, undefined)).toBe("Routine");
  });
});

describe("upsertRoutine et removeRoutine", () => {
  it("remplace une routine connue, ajoute une nouvelle, retire par identifiant", () => {
    const a = routineListingFixture({ id: "a", title: "A" });
    const b = routineListingFixture({ id: "b", title: "B" });
    expect(upsertRoutine([a], b)).toEqual([a, b]);
    expect(upsertRoutine([a, b], { ...a, title: "A2" }).map((r) => r.title)).toEqual(["A2", "B"]);
    expect(removeRoutine([a, b], "a")).toEqual([b]);
  });
});
