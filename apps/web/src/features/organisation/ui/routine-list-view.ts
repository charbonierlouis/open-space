import type { Id } from "@open-space/shared/domain";
import type { RoutineListing } from "../application/routine-api";
import type { RoutineLastResultKind } from "../domain/routine";
import type { TaskRoutineLink } from "../domain/task";
import { dayLabel, displaySummary, runLabel, shortRunLabel } from "./routine-format";
import { blockedView, type BlockedView } from "./routine-blocked-view";
import { costOf } from "./routine-form-view";
import { progressResult } from "./routine-progress-view";

// Modèle de vue de la liste des routines (#122) : tout ce que la carte d'une routine affiche, en
// français, calculé à partir de ce que l'API renvoie (le résumé, les échéances et le coût viennent du domaine).

/** L'avis de la maquette : où s'exécutent les routines, et ce qui arrive si l'ordinateur était éteint. */
export const COMPUTER_NOTICE =
  "Les routines s'exécutent sur votre ordinateur : il doit être allumé, avec Open Space ouvert ou l'application de bureau en arrière-plan (elle peut démarrer avec l'ordinateur). " +
  "Si une routine est manquée, elle suit son réglage « Si l'ordinateur était éteint ».";

/** Granularité de la minute : l'heure affichée est approximative. */
export const GRANULARITY_NOTE =
  "Une exécution peut démarrer quelques instants après l'heure prévue (« vers 8:00 »).";

export const ROUTINES_BACK_LABEL = "← Tableau des tâches";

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
  /** La liste des workflows est chargée : un nom absent veut dire « supprimé », pas « pas encore lu ». */
  readonly workflowsKnown?: boolean;
}

export const MISSING_WORKFLOW =
  "Le workflow de cette routine n'existe plus : elle ne se lancera pas. Choisissez-en un autre avec « Modifier ».";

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
  /** « lundi 14 décembre à 8:00 » : la prochaine échéance si la routine est active, sinon `null`. */
  readonly upcoming: string | null;
  readonly lastResult: { readonly tone: ResultTone } | null;
  readonly lastResultText: string;
  /** Sous-titre du tableau : « Studio Web », ou « Studio Web · workflow Dév → Relecture ». */
  readonly officeLine: string;
  /** Avatar du destinataire : initiale (★ pour le CEO, ⛓ pour un workflow) et nom. */
  readonly assigneeChip: { readonly initial: string; readonly name: string };
  /** « Lun. 30 nov., 8:00 », « En pause », « Terminée ». */
  readonly nextShort: string;
  /** Le workflow de la routine a été supprimé : ce qu'il faut faire ; `null` sinon. */
  readonly missingWorkflow: string | null;
  /** Pastille courte : « Étape 2/4 : Dév (en cours) », « À valider », « ✓ Validé », « Ignorée · ordinateur éteint » ; `null` : « — ». */
  readonly lastShort: { readonly text: string; readonly tone: ResultTone } | null;
  readonly cost: { readonly text: string; readonly alert: string | null };
  /** Fuseau, fin et politique en cas d'ordinateur éteint. */
  readonly details: readonly string[];
  readonly labels: { readonly switch: string; readonly edit: string; readonly history: string };
  /** Le workflow de l'exécution en cours est en pause : motif et actions ; `null` sinon. */
  readonly blocked: BlockedView | null;
}

const RESULTS: Record<
  RoutineLastResultKind,
  { text: string; short: string; tone: ResultTone; skipped: boolean }
> = {
  validated: { text: "validée", short: "✓ Validé", tone: "good", skipped: false },
  to_validate: { text: "à valider", short: "À valider", tone: "waiting", skipped: false },
  running: { text: "en cours", short: "En cours", tone: "waiting", skipped: false },
  waiting_answer: {
    text: "en attente de votre réponse",
    short: "Attend votre réponse",
    tone: "warning",
    skipped: false,
  },
  paused: { text: "en pause", short: "En pause", tone: "warning", skipped: false },
  failed: { text: "en échec", short: "En échec", tone: "bad", skipped: false },
  skipped_computer_off: {
    text: "Ignorée car l'ordinateur était éteint",
    short: "Ignorée · ordinateur éteint",
    tone: "warning",
    skipped: true,
  },
  skipped_previous_running: {
    text: "Ignorée car l'exécution précédente n'était pas finie",
    short: "Ignorée · exécution en cours",
    tone: "warning",
    skipped: true,
  },
  skipped_previous_paused: {
    text: "Sautée car le workflow attend votre action",
    short: "Sautée · workflow en pause",
    tone: "warning",
    skipped: true,
  },
  skipped_previous_question: {
    text: "Sautée car l'agent attend votre réponse",
    short: "Sautée · réponse attendue",
    tone: "warning",
    skipped: true,
  },
  skipped_assignee_unavailable: {
    text: "Ignorée car le destinataire n'est plus disponible",
    short: "Ignorée · destinataire absent",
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

function officeLine(routine: RoutineListing, names: RoutineNames): string {
  const office = names.offices[routine.officeId] ?? "";
  const { assignee } = routine;
  if (assignee.kind !== "workflow") return office;
  const workflow = names.workflows[assignee.workflowId];
  const named = workflow ? `workflow ${workflow}` : "workflow";
  return office ? `${office} · ${named}` : named;
}

function assigneeChip(
  routine: RoutineListing,
  names: RoutineNames,
): { initial: string; name: string } {
  const { assignee } = routine;
  switch (assignee.kind) {
    case "ceo":
      return { initial: "★", name: "Le CEO décide" };
    case "workflow":
      return { initial: "⛓", name: names.workflows[assignee.workflowId] ?? "Workflow introuvable" };
    case "agent": {
      const name = names.agents[assignee.agentId] ?? "Agent absent";
      return { initial: name.charAt(0).toUpperCase(), name };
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

function missingWorkflow({ assignee }: RoutineListing, names: RoutineNames): string | null {
  if (assignee.kind !== "workflow" || !names.workflowsKnown) return null;
  return names.workflows[assignee.workflowId] === undefined ? MISSING_WORKFLOW : null;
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
      const progress = progressResult(result?.workflowProgress, result?.kind);
      const when = result ? ` (${runLabel(result.dueAt, routine.timeZone, now)})` : "";
      const blocked = blockedView(routine.blocked, routine.title);
      return {
        id: routine.id,
        title: routine.title,
        summary: displaySummary(routine.schedule, routine.summary),
        approximateTime: routine.approximateTime,
        assignee: assigneeLabel(routine, names),
        officeName: names.offices[routine.officeId] ?? "",
        active: routine.status === "active",
        nextRun: nextRunLabel(routine, now),
        upcoming:
          routine.status === "active" && routine.nextRuns[0] !== undefined
            ? runLabel(routine.nextRuns[0], routine.timeZone, now)
            : null,
        lastResult: blocked
          ? { tone: "warning" }
          : known
            ? { tone: progress?.tone ?? known.tone }
            : null,
        lastResultText: blocked
          ? `Bloquée : étape « ${blocked.stepName} » en échec`
          : known
            ? known.skipped
              ? `${known.text}${when}`
              : `Dernière exécution : ${progress?.text ?? known.text}${when}`
            : "Aucune exécution pour l'instant.",
        cost: costOf(routine.runsPerWeek, routine.schedule),
        details: detailsOf(routine, now),
        officeLine: officeLine(routine, names),
        assigneeChip: assigneeChip(routine, names),
        nextShort:
          routine.status === "paused"
            ? "En pause"
            : routine.nextRuns[0] === undefined
              ? "Terminée"
              : shortRunLabel(routine.nextRuns[0], routine.timeZone),
        lastShort: blocked
          ? { text: `⏸ En pause : ${blocked.stepName}`, tone: "warning" }
          : (progress ?? (known ? { text: known.short, tone: known.tone } : null)),
        missingWorkflow: missingWorkflow(routine, names),
        labels: {
          switch: `Routine « ${routine.title} » active`,
          edit: `Modifier « ${routine.title} »`,
          history: `Historique de « ${routine.title} »`,
        },
        blocked,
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

/** Le lien d'une tâche vers sa routine, pour le détail de la tâche : identifiant et étiquette. */
export function taskRoutineLink(
  link: TaskRoutineLink | null,
  listing: RoutineLabelSource | undefined,
): { routineId: Id; label: string } | null {
  return link ? { routineId: link.routineId, label: routineCardLabel(link, listing) } : null;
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
