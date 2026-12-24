import type { Id } from "@open-space/shared/domain";
import type { CeoAssignFailure, CeoOutcome, CeoRequestEntry } from "../application/ceo-delegation";
import type { CeoTaskBrief } from "../application/ceo-decision-link";
import type {
  OrganisationApiFailure,
  TaskCreationRequest,
  TaskStatusChange,
} from "../application/organisation-api";
import type { CeoTeamMember } from "../domain/ceo-team";
import type { TaskChangeFailure } from "../application/task-commands-from-browser";
import type { Result } from "../domain/result";
import type { TaskDraft, TaskView } from "../domain/task";
import type { RoutineListing } from "../application/routine-api";
import type { RoutineFormValues } from "./routine-form-view";
import type { RoutineLabelSource } from "./routine-list-view";
import type { WorkflowRuns } from "./workflow-runs-provider";

type Outcome<T = TaskView> = Promise<Result<T, TaskChangeFailure>>;

/** Les actions que le tableau des tâches peut demander (celles de la session de l'Organisation). */
export interface BoardActions {
  createTask: (request: TaskCreationRequest) => Outcome;
  updateTask: (taskId: Id, changes: Partial<TaskDraft>) => Outcome;
  assignTask: (taskId: Id, agentId: Id) => Outcome;
  /** Le premier membre libre du groupe prendra la tâche (#416). */
  assignTaskToGroup: (taskId: Id, groupId: Id) => Outcome;
  unassignTask: (taskId: Id) => Outcome;
  changeTaskStatus: (taskId: Id, change: TaskStatusChange) => Outcome;
  deleteTask: (taskId: Id) => Outcome<void>;
}

/** Ce que le tableau demande au CEO (#88) : la composition (`src/app`) le raccorde à la répartition par le CEO. */
export interface BoardCeo {
  /** Avancement de la décision du CEO, par tâche. */
  readonly requests: Readonly<Record<Id, CeoRequestEntry>>;
  /** Réglage « Laisser le CEO confier directement ». */
  readonly autoAssign: boolean;
  request: (brief: CeoTaskBrief) => void;
  accept: (taskId: Id, reformulatedPrompt?: string) => Promise<Result<TaskView, CeoAssignFailure>>;
  chooseOther: (taskId: Id, agentId: Id) => Promise<Result<TaskView, CeoAssignFailure>>;
  team: () => Promise<Result<readonly CeoTeamMember[], OrganisationApiFailure>>;
  dismiss: (taskId: Id) => void;
  /** Écoute les résultats (réponse du CEO, échec, tâche confiée) ; stable d'un rendu à l'autre. */
  onOutcome: (listener: (outcome: CeoOutcome) => void) => () => void;
  /** Règle le réglage ; `false` : le serveur l'a refusé. */
  setAutoAssign: (enabled: boolean) => Promise<boolean>;
}

/** Le suivi des workflows que le tableau utilise (#75) : exécutions connues, lancement, relance, arrêt. */
export type BoardWorkflows = WorkflowRuns;

/** Ce que le tableau demande aux routines (#122) : le bouton « ↻ Routines », les cartes, et « Quand ? ». */
export interface BoardRoutines {
  /** Nombre de routines (bouton « ↻ Routines · 3 »). */
  readonly count: number;
  /** Les routines connues, pour écrire « Routine · chaque lundi à 8:00 » sur les cartes. */
  readonly byId: Readonly<Record<Id, RoutineLabelSource>>;
  /** Fuseau horaire du navigateur, proposé par défaut. */
  readonly timeZone: string;
  /** Crée la routine saisie dans « Nouvelle tâche » ; le message d'un refus est affichable. */
  create: (values: RoutineFormValues) => Promise<Result<RoutineListing, string>>;
  /** Ouvre la fenêtre « Routines », sur une routine si `routineId` est donné. */
  open: (routineId: Id | null) => void;
}
