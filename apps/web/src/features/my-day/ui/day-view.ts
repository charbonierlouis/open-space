import type { DaySummary } from "../domain/day-summary";

// Modèles de vue de « Ma journée » (fonctions pures) : barre du haut, panneau et ligne de l'agent.

const MINUTE = 60_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** « 9 h 05 » : heure locale. */
export function timeOfDay(time: number): string {
  const date = new Date(time);
  return `${date.getHours()} h ${pad(date.getMinutes())}`;
}

/** « moins d'1 min », « 45 min », « 1 h 12 » : temps de travail. */
export function formatWorkTime(ms: number): string {
  if (ms > 0 && ms < MINUTE) return "moins d'1 min";
  const minutes = Math.floor(ms / MINUTE);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${pad(minutes % 60)}`;
}

/** Tâches finies comparées à hier. */
export function comparisonText(today: number, yesterday: number): string {
  const diff = today - yesterday;
  if (diff === 0) return "Comme hier";
  return `${diff > 0 ? "+" : "−"}${Math.abs(diff)} par rapport à hier`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export interface DayBarView {
  readonly time: string;
  readonly working: { readonly text: string; readonly label: string };
  readonly finished: { readonly text: string; readonly label: string };
}

/** Barre du haut : heure, agents au travail, tâches finies aujourd'hui (`null` : pas encore lues). */
export function dayBarView(input: {
  now: number;
  working: number;
  finishedToday: number | null;
}): DayBarView {
  const { working, finishedToday } = input;
  return {
    time: timeOfDay(input.now),
    working: {
      text: working === 0 ? "Au repos" : `${working} au travail`,
      label:
        working === 0
          ? "Aucun agent au travail"
          : `${plural(working, "agent", "agents")} au travail`,
    },
    finished:
      finishedToday === null
        ? { text: "–", label: "Tâches finies aujourd'hui : en cours de lecture" }
        : {
            text: String(finishedToday),
            label:
              finishedToday === 0
                ? "Aucune tâche finie aujourd'hui"
                : `${plural(finishedToday, "tâche finie", "tâches finies")} aujourd'hui`,
          },
  };
}

export interface DayFigure {
  readonly id: "finished" | "working" | "time";
  readonly label: string;
  readonly value: string;
  readonly detail: string | null;
}

export interface RankingRow {
  readonly agentId: string;
  readonly name: string;
  readonly percent: number;
  readonly workText: string;
}

export interface DayPanelView {
  readonly figures: readonly DayFigure[];
  readonly ranking: readonly RankingRow[];
  /** Message quand personne n'a travaillé ; `null` sinon (ou tant que le journal n'est pas lu). */
  readonly rankingEmpty: string | null;
  /** « Chiffres partiels » quand le journal n'a pas pu être lu en entier ; `null` sinon. */
  readonly partialNotice: string | null;
}

/** Trois chiffres et « Qui a le plus travaillé aujourd'hui » (part de chaque agent, en %). */
export function dayPanelView(input: {
  summary: DaySummary | null;
  names: Readonly<Record<string, string | undefined>>;
  working: number;
  partial?: boolean;
}): DayPanelView {
  const { summary } = input;
  return {
    figures: [
      {
        id: "finished",
        label: "Tâches finies",
        value: summary ? String(summary.finishedToday) : "–",
        detail: summary ? comparisonText(summary.finishedToday, summary.finishedYesterday) : null,
      },
      { id: "working", label: "Agents au travail", value: String(input.working), detail: null },
      {
        id: "time",
        label: "Temps de travail",
        value: summary ? formatWorkTime(summary.workMs) : "–",
        detail: null,
      },
    ],
    ranking: (summary?.byAgent ?? []).map((agent) => ({
      agentId: agent.agentId,
      name: input.names[agent.agentId] ?? "Ancien agent",
      percent: agent.sharePercent,
      workText: formatWorkTime(agent.workMs),
    })),
    rankingEmpty:
      summary && summary.byAgent.length === 0 ? "Personne n'a encore travaillé aujourd'hui." : null,
    partialNotice: input.partial
      ? "Chiffres partiels : le journal est trop long pour être lu en entier."
      : null,
  };
}

/** Ligne du panneau de l'agent : son temps de travail et sa part d'utilisation aujourd'hui. */
export function agentDayLine(day: { workMs: number; sharePercent: number } | null): string | null {
  return day
    ? `Aujourd'hui : ${formatWorkTime(day.workMs)} de travail · ${day.sharePercent} % du travail de l'équipe`
    : null;
}
