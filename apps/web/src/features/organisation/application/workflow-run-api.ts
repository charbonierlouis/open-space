import type { Id, StepVerdict } from "@open-space/shared/domain";
import type { Result } from "../domain/result";
import type { WorkflowStep } from "../domain/workflow";
import type { StepIssue, StopReason, WorkflowRun, WorkflowRunStatus } from "../domain/workflow-run";
import type { CompanyApiFailure } from "./company-api";

/** Une étape de l'historique d'une exécution, telle que l'API la renvoie (`workflowRunDto`). */
export interface RunHistoryEntry {
  readonly stepId: string;
  readonly agentId: Id;
  readonly attemptId: Id;
  readonly startedAt: number;
  readonly finishedAt: number | null;
  readonly issue: StepIssue;
  /** Résultat tronqué par le serveur ; nul tant que l'étape n'est pas finie. */
  readonly result: string | null;
  readonly resultTruncated: boolean;
  readonly verdict: StepVerdict | null;
  readonly failure: string | null;
  /** L'ordinateur a refusé la commande de cette étape (`invalid_command`) ; absent sinon. */
  readonly invalidCommand?: true;
}

/**
 * L'exécution d'un workflow sur une tâche vue du navigateur : ce que le serveur expose
 * (`workflowRunDto`), sans le contexte transmis d'étape en étape (détail du moteur).
 */
export interface WorkflowRunView extends Pick<
  WorkflowRun,
  | "id"
  | "taskId"
  | "workflowId"
  | "status"
  | "stopReason"
  | "pauseMessage"
  | "currentStepId"
  | "loops"
  | "maxLoops"
  | "startedByAgent"
  | "createdAt"
  | "updatedAt"
> {
  readonly status: WorkflowRunStatus;
  readonly stopReason: StopReason | null;
  /** Motif lisible de l'arrêt (« Trop de corrections : à vous de décider »), nul sinon. */
  readonly stopMessage: string | null;
  /** L'étape courante attend d'être envoyée à l'ordinateur (aucune session ne tourne). */
  readonly awaitingDispatch: boolean;
  /** La session de l'étape a démarré sur l'ordinateur ; faux : réservée, pas encore démarrée. */
  readonly launched: boolean;
  /**
   * L'exécution explique encore la tâche (active, ou celle qui a mis la tâche « À valider » sans que la
   * tâche ait été retravaillée depuis). Faux : une ancienne exécution, à ne pas montrer avec le résultat.
   */
  readonly current: boolean;
  /** Instantané des étapes au lancement, chacune avec son agent. */
  readonly steps: readonly WorkflowStep[];
  readonly history: readonly RunHistoryEntry[];
}

/**
 * Port sortant : `/api/tasks/{id}/workflow` vu du navigateur (#73, #75). Le lancement ne demande que le
 * workflow : chaque étape désigne déjà son agent.
 */
export interface WorkflowRunApi {
  /** Confie la tâche (Backlog ou À faire) à un workflow de l'entreprise. */
  launch(taskId: Id, workflowId: string): Promise<Result<WorkflowRunView, CompanyApiFailure>>;
  /** L'exécution active, sinon la dernière ; `null` si la tâche n'a jamais suivi de workflow. */
  get(taskId: Id): Promise<Result<WorkflowRunView | null, CompanyApiFailure>>;
  /** « Relancer l'étape » : seulement depuis la pause. */
  retry(taskId: Id): Promise<Result<WorkflowRunView, CompanyApiFailure>>;
  /** « Arrêter le workflow » : refusé pendant qu'une session tourne. */
  stop(taskId: Id): Promise<Result<WorkflowRunView, CompanyApiFailure>>;
}
