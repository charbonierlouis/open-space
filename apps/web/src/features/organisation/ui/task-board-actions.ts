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
import type { WorkflowRuns } from "./workflow-runs-provider";

type Outcome<T = TaskView> = Promise<Result<T, TaskChangeFailure>>;

/** Les actions que le tableau des tâches peut demander (celles de la session de l'Organisation). */
export interface BoardActions {
  createTask: (request: TaskCreationRequest) => Outcome;
  updateTask: (taskId: Id, changes: Partial<TaskDraft>) => Outcome;
  assignTask: (taskId: Id, agentId: Id) => Outcome;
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
