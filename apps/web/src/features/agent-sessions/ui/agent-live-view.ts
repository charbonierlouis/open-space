import type { AgentActivity, Id } from "@open-space/shared/domain";
import type { LiveActivity } from "../domain/live-activity";
import {
  journalStartedAt,
  type JournalEntry,
  type PermissionIssue,
  type ToolKind,
} from "../domain/activity-journal";
import type { TaskMessageDelivery } from "../domain/task-message";
import type { PauseBoard, PausePhase } from "../domain/task-pause";

/** Ce que le panneau sait d'une tâche (le composition root la tire des tâches de l'organisation). */
export interface PanelTask {
  readonly id: Id;
  readonly title: string;
  readonly description: string;
  readonly status: "backlog" | "todo" | "in_progress" | "review" | "done";
  readonly agentId: Id | null;
  /** Dernière modification (ms epoch) : sert d'heure de fin pour une tâche finie. */
  readonly updatedAt: number;
  /** Durée de travail de la dernière session, quand elle est connue. */
  readonly durationMs?: number;
  /**
   * Étape de workflow en cours pour cette tâche (« Workflow · étape 2 sur 3 : Relire »), formulée par la
   * composition à partir de l'exécution (`organisation`) : ce contexte n'importe pas `organisation`.
   */
  readonly workflowStep?: string;
  /** L'agent attend une réponse sur cette tâche (#328) : aucune session ne tourne. */
  readonly awaitingAnswer?: boolean;
  /** Mise en pause par l'utilisateur, d'après le serveur (#423). */
  readonly paused?: boolean;
  /** La session de la tâche n'a pas encore démarré sur l'ordinateur : rien à interrompre. */
  readonly notStarted?: boolean;
}

export interface AgentLiveInput {
  readonly agentId: Id;
  readonly name: string;
  readonly officeName: string;
  readonly tasks: readonly PanelTask[];
  readonly activity: LiveActivity | undefined;
  readonly now: number;
  readonly linked: boolean;
  /** Journal de l'agent (tâche et démarrage) : utilisé seulement s'il est celui de la tâche affichée. */
  readonly journal?: { readonly taskId: Id; readonly startedAt: number };
  /** Pause de chaque tâche, d'après l'ordinateur (#423) ; à défaut, celle du serveur fait foi. */
  readonly pauses?: PauseBoard;
  /** La limite d'utilisation de Claude est atteinte (#15) : les agents attendent la remise à zéro. */
  readonly paused?: boolean;
  /**
   * Ligne du pied « Aujourd'hui : … » tirée du journal du jour (temps de travail et part
   * d'utilisation), formulée par la composition ; remplace le pied calculé des tâches.
   */
  readonly dayLine?: string | null;
}

export interface AgentLiveView {
  /** `paused` : mise en pause par l'utilisateur (#423). */
  readonly status: { readonly label: string; readonly live: boolean; readonly paused?: true };
  readonly current: {
    readonly taskId: Id;
    readonly title: string;
    readonly description: string;
    readonly since: string;
    /** Étape de workflow en cours (#75) ; nulle hors workflow. */
    readonly workflowStep: string | null;
    /** Où en est la pause de la tâche (#423). */
    readonly phase: PausePhase;
    /** Une session tourne : « Interrompre » a un sens. */
    readonly interruptible: boolean;
  } | null;
  readonly free: {
    readonly message: string;
    readonly recent: readonly {
      readonly id: Id;
      readonly title: string;
      readonly statusLabel: string;
      readonly time: string;
      readonly duration: string | null;
    }[];
  } | null;
  readonly footer: string;
}

const RECENT_TASKS = 5;
/** Statut d'un agent retenu par la limite d'utilisation de Claude (#15). */
const PAUSED_LABEL = "En pause : limite d'utilisation";
/** Pause demandée par l'utilisateur (#423) : texte distinct de la limite d'utilisation. */
const PHASE_LABELS: Readonly<Record<Exclude<PausePhase, "working">, string>> = {
  pausing: "Mise en pause…",
  paused: "En pause",
  resuming: "Reprend sa tâche…",
};
const MINUTE = 60_000;

const ACTIVITY_LABELS: Readonly<Record<AgentActivity, string>> = {
  idle: "Libre",
  thinking: "Réfléchit…",
  reading: "Lit ou cherche…",
  editing: "Modifie un fichier…",
  running_command: "Lance une commande…",
  waiting_permission: "Attend votre autorisation…",
  done: "A terminé",
  error: "A rencontré un problème",
};

/** Activités qu'une session démarrée peut seule avoir : les autres peuvent rester de l'étape d'avant. */
const SESSION_ACTIVITIES: ReadonlySet<AgentActivity> = new Set<AgentActivity>([
  "thinking",
  "reading",
  "editing",
  "running_command",
  "waiting_permission",
]);

const STATUS_LABELS: Readonly<Record<PanelTask["status"], string>> = {
  backlog: "à préparer",
  todo: "à faire",
  in_progress: "en cours",
  review: "à valider",
  done: "terminée",
};

const pad = (n: number) => String(n).padStart(2, "0");
export const clockTime = (at: number): string => {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const minutes = (ms: number) => `${Math.max(1, Math.round(ms / MINUTE))} min`;

function since(from: number, now: number): string {
  const elapsed = Math.max(0, now - from);
  if (elapsed < MINUTE) return "à l'instant";
  if (elapsed < 60 * MINUTE) return `depuis ${Math.floor(elapsed / MINUTE)} min`;
  return `depuis ${Math.floor(elapsed / (60 * MINUTE))} h`;
}

/**
 * « Aujourd'hui : N tâches finies · X min de travail ». Les tâches n'ont pas de date de démarrage :
 * la durée vient de la dernière session connue (`durationMs`) ; sans aucune durée, seul le nombre
 * de tâches est affiché.
 */
function footer(tasks: readonly PanelTask[], now: number): string {
  const startOfDay = new Date(now).setHours(0, 0, 0, 0);
  const finished = tasks.filter(
    (t) => (t.status === "done" || t.status === "review") && t.updatedAt >= startOfDay,
  );
  const known = finished.filter((t) => t.durationMs !== undefined);
  const count = `${finished.length} ${finished.length > 1 ? "tâches finies" : "tâche finie"}`;
  if (known.length === 0) return `Aujourd'hui : ${count}`;
  const total = known.reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
  return `Aujourd'hui : ${count} · ${minutes(total)} de travail`;
}

/** Modèle de vue de l'onglet « En direct » (fonction pure). */
export function agentLiveView(input: AgentLiveInput): AgentLiveView {
  const { activity, linked, name, officeName, now } = input;
  const mine = input.tasks.filter((t) => t.agentId === input.agentId);
  const running =
    mine.find((t) => t.id === activity?.taskId) ??
    mine.find((t) => t.status === "in_progress" && !t.awaitingAnswer);
  const awaiting = running === undefined && mine.some((t) => t.awaitingAnswer);
  const live = activity !== undefined && linked;
  // Pause : un agent qui a une tâche à faire l'attend, sans voyant « en direct » (il ne travaille pas).
  const waitingForReset =
    input.paused === true && !live && mine.some((t) => t.status === "todo" || t === running);
  // Reprise depuis un autre onglet : l'agent agit, même si les tâches ne sont pas encore relues.
  const working = live && activity.taskId === running?.id && activity.activity !== "idle";
  const phase: PausePhase =
    (running && input.pauses?.[running.id]?.phase) ??
    (running?.paused && !working ? "paused" : "working");
  const status =
    linked && phase !== "working"
      ? {
          label: PHASE_LABELS[phase],
          live: false,
          ...(phase === "paused" ? { paused: true as const } : {}),
        }
      : live
        ? { label: ACTIVITY_LABELS[activity.activity], live: activity.activity !== "idle" }
        : waitingForReset
          ? { label: PAUSED_LABEL, live: false }
          : {
              label: running
                ? linked
                  ? "En attente"
                  : "Ordinateur déconnecté"
                : awaiting
                  ? "Attend votre réponse"
                  : "Libre",
              live: false,
            };
  const current = running
    ? {
        taskId: running.id,
        title: running.title,
        description: running.description,
        workflowStep: running.workflowStep ?? null,
        phase,
        // L'activité en direct peut devancer la relecture de l'exécution : elle l'emporte.
        interruptible:
          !running.notStarted ||
          phase !== "working" ||
          (activity?.taskId === running.id && SESSION_ACTIVITIES.has(activity.activity)),
        since: since(
          journalStartedAt(input.journal, running.id) ?? activity?.since ?? running.updatedAt,
          now,
        ),
      }
    : null;
  const free = current
    ? null
    : {
        message: awaiting
          ? `${name} reprendra sa tâche avec votre réponse.`
          : `${name} est disponible au ${officeName}.`,
        recent: [...mine]
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, RECENT_TASKS)
          .map((t) => ({
            id: t.id,
            title: t.title,
            statusLabel: t.awaitingAnswer ? "attend votre réponse" : STATUS_LABELS[t.status],
            time: clockTime(t.updatedAt),
            duration: t.durationMs !== undefined ? minutes(t.durationMs) : null,
          })),
      };
  return { status, current, free, footer: input.dayLine ?? footer(mine, now) };
}

const TOOL_TITLES: Readonly<Record<ToolKind, string>> = {
  read: "Lit un fichier",
  search: "Cherche dans le projet",
  edit: "Modifie un fichier",
  command: "Lance une commande",
  web: "Consulte un site",
  other: "Utilise un outil",
};
const TOOL_REQUESTS: Readonly<Record<ToolKind, string>> = {
  read: "de lire un fichier",
  search: "de chercher dans le projet",
  edit: "de modifier un fichier",
  command: "de lancer une commande",
  web: "de consulter un site",
  other: "d'utiliser un outil",
};
const ISSUE_LABELS: Readonly<Record<PermissionIssue, string>> = {
  pending: "en attente",
  allowed: "autorisée",
  denied: "refusée",
  expired: "expirée",
};

export interface JournalLine {
  readonly kind: JournalEntry["kind"];
  readonly title: string;
  /** Chemin, commande ou message : à afficher en texte brut. */
  readonly detail?: string;
  readonly outcomeLabel?: string;
  /** Mention sur l'appel d'un outil accordé automatiquement (#298). */
  readonly note?: string;
}

/** Mention de l'appel d'un outil d'un connecteur autorisé automatiquement (#298). */
export const AUTO_ALLOWED_NOTE = "Accordé automatiquement";

/** Une entrée du journal, en mots simples. */
const DELIVERY_LABELS: Readonly<Record<TaskMessageDelivery, string>> = {
  sending: "Envoi…",
  sent: "Envoyé",
  read: "✓ Reçu",
  rejected: "Non envoyé",
  unconfirmed: "Non confirmé",
};

export function journalLine(entry: JournalEntry): JournalLine {
  const { kind, text } = entry;
  const withDetail = text !== undefined ? { detail: text } : {};
  switch (kind) {
    case "message":
      return { kind, title: "Dit", ...(text !== undefined ? { detail: `« ${text} »` } : {}) };
    case "user_message":
      return {
        kind,
        title: "Vous",
        ...withDetail,
        outcomeLabel: DELIVERY_LABELS[entry.delivery ?? "sending"],
      };
    case "started":
      return { kind, title: "Démarre la tâche" };
    case "paused":
      return { kind, title: "Pause demandée par vous" };
    case "resumed":
      return { kind, title: "Reprend la tâche" };
    case "finished":
      return {
        kind,
        title: entry.outcome === "failed" ? "La tâche s'est arrêtée" : "Termine la tâche",
      };
    case "permission": {
      const tool = entry.permission?.tool ?? "other";
      return {
        kind,
        title: `A demandé l'autorisation ${TOOL_REQUESTS[tool]}`,
        ...withDetail,
        outcomeLabel: ISSUE_LABELS[entry.permission?.outcome ?? "pending"],
      };
    }
    default:
      return {
        kind,
        title: TOOL_TITLES[kind],
        ...withDetail,
        ...(entry.autoAllowed === true ? { note: AUTO_ALLOWED_NOTE } : {}),
      };
  }
}

/** Où rendre le focus après la confirmation : le déclencheur, ou le titre du journal si la carte a disparu. */
export const interruptFocusTarget = (cardVisible: boolean): "trigger" | "heading" =>
  cardVisible ? "trigger" : "heading";
export const INTERRUPT_CONFIRM_LABEL = "Interrompre";
export const INTERRUPT_CANCEL_LABEL = "Laisser travailler";
export const interruptQuestion = (name: string) => `Interrompre ${name} ?`;
export const interruptWarning = (name: string, title: string) =>
  `Elle arrête « ${title} » tout de suite. Ce qu'elle a déjà modifié reste dans vos fichiers. ` +
  `La tâche revient dans « À faire » : vous pourrez la relancer.`;

/** Textes de la confirmation : interrompre une tâche en cours, ou abandonner une tâche en pause (#423). */
export function interruptTexts(name: string, title: string, paused: boolean) {
  return paused
    ? {
        trigger: "Abandonner",
        confirm: "Abandonner la tâche",
        cancel: "Laisser en pause",
        question: `Abandonner la tâche de ${name} ?`,
        warning:
          `« ${title} » ne pourra plus reprendre là où elle s'est arrêtée. Ce qui a déjà été modifié reste dans vos fichiers. ` +
          `La tâche revient dans « À faire » : vous pourrez la relancer depuis le début.`,
      }
    : {
        trigger: "Interrompre",
        confirm: INTERRUPT_CONFIRM_LABEL,
        cancel: INTERRUPT_CANCEL_LABEL,
        question: interruptQuestion(name),
        warning: interruptWarning(name, title),
      };
}

/** Confirmation de l'interruption : envoie `agent.interrupt` et dit si l'ordinateur était relié. */
export function confirmInterrupt(
  agentId: Id,
  interrupt: (agentId: Id) => boolean,
): { sent: true } | { sent: false; message: string } {
  return interrupt(agentId)
    ? { sent: true }
    : { sent: false, message: "Impossible d'interrompre : l'ordinateur n'est pas relié." };
}

/** Onglet à activer après une touche (flèches, Début, Fin) ; `null` pour toute autre touche. */
export function nextTabIndex(index: number, key: string, count: number): number | null {
  if (key === "ArrowRight") return (index + 1) % count;
  if (key === "ArrowLeft") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
