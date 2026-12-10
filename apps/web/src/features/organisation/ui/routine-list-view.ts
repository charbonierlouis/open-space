import type { Id } from "@open-space/shared/domain";
import type { RoutineListing } from "../application/routine-api";
import type { RoutineLastResultKind } from "../domain/routine";
import type { TaskRoutineLink } from "../domain/task";
import { dayLabel, displaySummary, runLabel } from "./routine-format";
import { costOf } from "./routine-form-view";

// Modèle de vue de la liste des routines (#122) : tout ce que la carte d'une routine affiche, en
// français, calculé à partir de ce que l'API renvoie (le résumé, les échéances et le coût viennent du domaine).

/** Dit que les routines s'exécutent sur l'ordinateur, et la granularité de la minute. */
export const COMPUTER_NOTICE =
  "Les routines s'exécutent sur votre ordinateur : il doit être allumé, avec Open Space ouvert ou l'application de bureau en arrière-plan. " +
  "Une exécution peut démarrer quelques instants après l'heure prévue (« vers 8:00 »).";

export const EMPTY_ROUTINES =
  "Vous n'avez pas encore de routine. Créez-en une pour qu'une tâche se lance seule, à une date ou régulièrement.";

/** Le bouton du tableau des tâches : « ↻ Routines · 3 » ; le nom accessible n'a pas la flèche décorative. */
export function routinesButton(count: number): { text: string; label: string } {
  return {
    text: count === 0 ? "↻ Routines" : `↻ Routines · ${count}`,
    label: count === 0 ? "Routines" : `Routines · ${count}`,
  };
}

/** Les noms que la liste affiche à la place des identifiants. */
export interface RoutineNames {
  readonly agents: Readonly<Record<Id, string>>;
  readonly offices: Readonly<Record<Id, string>>;
  readonly workflows: Readonly<Record<string, string>>;
}

export type ResultTone = "good" | "waiting" | "warning" | "bad";

export interface RoutineCardView {
  readonly id: Id;
  readonly title: string;
  /** « Chaque lundi à 8:00 », ou « Réglage avancé : … ». */
  readonly summary: string;
  /** « vers 8:00 » ; `null` pour un réglage avancé. */
  readonly approximateTime: string | null;
  /** « Confiée à Rose ». */
  readonly assignee: string;
  readonly officeName: string;
  readonly active: boolean;
  readonly nextRun: string;
  readonly lastResult: { readonly tone: ResultTone } | null;
  readonly lastResultText: string;
  readonly cost: { readonly text: string; readonly alert: string | null };
  /** Fuseau, fin et politique en cas d'ordinateur éteint. */
  readonly details: readonly string[];
  readonly labels: { readonly switch: string; readonly edit: string; readonly history: string };
}

const RESULTS: Record<RoutineLastResultKind, { text: string; tone: ResultTone; skipped: boolean }> =
  {
    validated: { text: "validée", tone: "good", skipped: false },
    to_validate: { text: "à valider", tone: "waiting", skipped: false },
    running: { text: "en cours", tone: "waiting", skipped: false },
    failed: { text: "en échec", tone: "bad", skipped: false },
    skipped_computer_off: {
      text: "Ignorée car l'ordinateur était éteint",
      tone: "warning",
      skipped: true,
    },
    skipped_previous_running: {
      text: "Ignorée car l'exécution précédente n'était pas finie",
      tone: "warning",
      skipped: true,
    },
    skipped_assignee_unavailable: {
      text: "Ignorée car le destinataire n'est plus disponible",
      tone: "warning",
      skipped: true,
    },
  };

function assigneeLabel(routine: RoutineListing, names: RoutineNames): string {
  const { assignee } = routine;
  switch (assignee.kind) {
    case "ceo":
      return "Confiée au CEO";
    case "agent": {
      const name = names.agents[assignee.agentId];
      return name ? `Confiée à ${name}` : "Confiée à un agent qui n'est plus là";
    }
    case "workflow": {
      const name = names.workflows[assignee.workflowId];
      return name ? `Confiée au workflow « ${name} »` : "Confiée à un workflow introuvable";
    }
  }
}

function nextRunLabel(routine: RoutineListing, now: number): string {
  if (routine.status === "paused") {
    return "En pause : aucune exécution tant qu'elle n'est pas reprise.";
  }
  const [next] = routine.nextRuns;
  if (next === undefined) return "Terminée : aucune exécution à venir.";
  return `Prochaine exécution : ${runLabel(next, routine.timeZone, now)}`;
}

function detailsOf(routine: RoutineListing, now: number): string[] {
  const details = [`Fuseau : ${routine.timeZone}`];
  if (routine.endsAt !== null) {
    details.push(`Jusqu'au ${dayLabel(routine.endsAt, routine.timeZone, now)}`);
  }
  if (routine.missedPolicy === "skip") details.push("Si l'ordinateur est éteint : ignorée");
  return details;
}

/** Actives d'abord (la plus proche en tête), puis terminées, puis en pause. */
function rank(routine: RoutineListing): number {
  if (routine.status === "paused") return 2;
  return routine.nextDueAt === null ? 1 : 0;
}

export function routineCards(
  routines: readonly RoutineListing[],
  names: RoutineNames,
  now: number,
): RoutineCardView[] {
  return [...routines]
    .sort(
      (a, b) =>
        rank(a) - rank(b) || (a.nextDueAt ?? 0) - (b.nextDueAt ?? 0) || a.createdAt - b.createdAt,
    )
    .map((routine) => {
      const result = routine.lastResult;
      const known = result ? RESULTS[result.kind] : null;
      const when = result ? ` (${runLabel(result.dueAt, routine.timeZone, now)})` : "";
      return {
        id: routine.id,
        title: routine.title,
        summary: displaySummary(routine.schedule, routine.summary),
        approximateTime: routine.approximateTime,
        assignee: assigneeLabel(routine, names),
        officeName: names.offices[routine.officeId] ?? "",
        active: routine.status === "active",
        nextRun: nextRunLabel(routine, now),
        lastResult: known ? { tone: known.tone } : null,
        lastResultText: known
          ? known.skipped
            ? `${known.text}${when}`
            : `Dernière exécution : ${known.text}${when}`
          : "Aucune exécution pour l'instant.",
        cost: costOf(routine.runsPerWeek, routine.schedule),
        details: detailsOf(routine, now),
        labels: {
          switch: `Routine « ${routine.title} » active`,
          edit: `Modifier « ${routine.title} »`,
          history: `Historique de « ${routine.title} »`,
        },
      };
    });
}

/** Ce qu'il faut savoir d'une routine pour écrire l'étiquette de la carte d'une de ses tâches. */
export type RoutineLabelSource = Pick<RoutineListing, "summary" | "schedule">;

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/**
 * Étiquette d'une tâche issue d'une routine, sur sa carte : « Routine · chaque lundi à 8:00 ».
 * `listing` est la routine liée, quand elle est connue.
 */
export function routineCardLabel(
  link: TaskRoutineLink,
  listing: RoutineLabelSource | undefined,
): string {
  if (link.manual) return "Routine · lancée à la main";
  if (!listing) return "Routine";
  if (listing.schedule.kind === "cron") return "Routine · réglage avancé";
  return `Routine · ${lowerFirst(listing.summary)}`;
}

export const upsertRoutine = (
  list: readonly RoutineListing[],
  routine: RoutineListing,
): RoutineListing[] =>
  list.some((item) => item.id === routine.id)
    ? list.map((item) => (item.id === routine.id ? routine : item))
    : [...list, routine];

export const removeRoutine = (list: readonly RoutineListing[], id: Id): RoutineListing[] =>
  list.filter((item) => item.id !== id);
