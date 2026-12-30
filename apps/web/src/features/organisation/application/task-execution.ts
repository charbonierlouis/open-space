import type { Id } from "@open-space/shared/domain";
import type { TaskAssignment, TaskResumption } from "../domain/dispatch";
import type { TaskLifecycleEvent } from "../domain/task-lifecycle";

/** Délai (ms) entre deux passages de répartition tant que l'ordinateur est relié. */
export const DISPATCH_POLL_MS = 30_000;

/**
 * Plafond unique de capacité : sessions simultanées prises en compte par la répartition, et sessions
 * `running` retenues d'un snapshot (aucune session vivante ne doit manquer dans `alive`).
 */
export const MAX_DISPATCH_CAPACITY = 64;

/** Sessions rapportées à la réconciliation : les tâches en pause (#423) s'ajoutent, sans prendre de place. */
export const MAX_REPORTED_SESSIONS = 256;

/** Délai avant le premier rejeu d'un relais en échec passager ; il double jusqu'à `RELAY_RETRY_MAX_MS`. */
export const RELAY_RETRY_BASE_MS = 1_000;
export const RELAY_RETRY_MAX_MS = 30_000;

/**
 * Envois d'une même tâche sans aucune réponse de l'ordinateur avant d'arrêter de la renvoyer (#468). Une
 * application de bureau pas à jour refuse certaines commandes sans dire de quelle tâche il s'agit.
 */
export const MAX_UNANSWERED_LAUNCHES = 3;

/** Motif donné à l'utilisateur quand ce plafond est atteint. */
export const UNANSWERED_LAUNCH_MESSAGE = `aucune réponse après ${MAX_UNANSWERED_LAUNCHES} envois. Vérifiez que l'application de bureau est à jour`;

/** Session en cours de l'ordinateur au moment où il est relié. */
export interface RunningAttempt {
  readonly taskId: Id;
  readonly agentId: Id;
  readonly attemptId: Id;
}

/** Fin de tâche (en direct ou rejouée par le snapshot). */
export type FinishedEvent = Extract<
  TaskLifecycleEvent,
  { type: "completed" | "failed" | "question" }
>;

/** État des sessions de l'ordinateur à l'instant où il est relié (`bridge.snapshot`). */
export interface SnapshotNotice {
  readonly type: "snapshot";
  /** Sessions simultanées que l'ordinateur accepte. */
  readonly capacity: number;
  readonly running: readonly RunningAttempt[];
  /** Tâches en pause sur l'ordinateur (#423) ; absent : aucune. */
  readonly paused?: readonly RunningAttempt[];
  /** Fins récentes, de la plus ancienne à la plus récente. */
  readonly finished: readonly FinishedEvent[];
  /**
   * Snapshot rejoué à un abonné tardif (pris à l'authentification, peut être vieux) : bon pour la
   * capacité seulement, jamais pour relayer des fins ni réconcilier.
   */
  readonly replayed?: boolean;
}

/** Ce que l'exécution des tâches signale : cycle de vie d'une tentative, snapshot, perte du lien. */
export type ExecutionNotice =
  | TaskLifecycleEvent
  | SnapshotNotice
  /** L'ordinateur a refusé une reprise (#423) : la tâche y est restée en pause. */
  | { readonly type: "resume_refused"; readonly taskId: Id; readonly attemptId: Id }
  | { readonly type: "unlinked" };

/**
 * Porte de la répartition : fermée (`isPaused`), plus aucune tâche n'est réservée ni confiée à
 * l'ordinateur. Branchée par la composition sur la pause de l'utilisation de Claude (#15) : ce
 * contexte ignore d'où vient la pause.
 */
export interface DispatchGate {
  isPaused(): boolean;
}

/** Porte toujours ouverte (aucune pause). */
export const OPEN_GATE: DispatchGate = { isPaused: () => false };

/** Lien vers l'exécution des tâches (le bridge, derrière une couche anti-corruption). */
export interface TaskExecutionLink {
  subscribe(listener: (notice: ExecutionNotice) => void): () => void;
  /** Lance une affectation ; `false` si l'ordinateur n'est pas relié (rien n'est parti). */
  launch(assignment: TaskAssignment): boolean;
  /** Reprend une tâche en pause (#423) ; `false` si l'ordinateur n'est pas relié. */
  resume(resumption: TaskResumption): boolean;
}

export interface Scheduler {
  /** Programme `task` dans `delayMs` ; renvoie l'annulation. */
  schedule(delayMs: number, task: () => void): () => void;
}
