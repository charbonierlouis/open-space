import type { Id } from "@open-space/shared/domain";
import type { Result } from "../domain/result";
import type {
  Routine,
  RoutineAssignee,
  RoutineBlocked,
  RoutineLastResult,
  RoutineSkipReason,
  RoutineStatus,
  MissedPolicy,
} from "../domain/routine";
import type { RoutineSchedule } from "../domain/routine-schedule";
import type { TaskView } from "../domain/task";
import type { WorkflowProgress } from "../domain/workflow-run";
import type { CompanyApiFailure } from "./company-api";

/**
 * Une routine telle que l'API la liste (#122) : ses champs, et ce que la liste affiche — résumé du
 * planning, « vers 8:00 », prochaines exécutions (vide en pause), dernier résultat, estimation
 * d'exécutions par semaine et alerte de coût. Tout vient du domaine du serveur.
 */
export interface RoutineListing extends Routine {
  readonly summary: string;
  /** « vers 8:00 » ; `null` pour un planning avancé (plusieurs heures possibles). */
  readonly approximateTime: string | null;
  readonly nextRuns: readonly number[];
  readonly lastResult: RoutineLastResult | null;
  /** Workflow de l'exécution en cours en pause (#233) ; `null` sinon, ou serveur plus ancien. */
  readonly blocked: RoutineBlocked | null;
  readonly runsPerWeek: number;
  readonly costly: boolean;
}

/**
 * Demande de création ou de modification : le bureau n'est envoyé que pour un workflow (pour un
 * agent ou le CEO, le serveur le déduit).
 */
export interface RoutineRequest {
  readonly title: string;
  readonly description: string;
  readonly assignee: RoutineAssignee;
  readonly schedule: RoutineSchedule;
  readonly timeZone: string;
  readonly officeId?: Id;
  readonly endsAt: number | null;
  readonly missedPolicy: MissedPolicy;
}

/** Changements partiels ; `status` met en pause ou reprend. */
export type RoutineChanges = Partial<RoutineRequest> & { readonly status?: RoutineStatus };

/** Une ligne de l'historique : une exécution (tâche liée) ou une échéance ignorée. */
export type RoutineRun =
  | {
      readonly kind: "task";
      readonly dueAt: number;
      readonly task: TaskView;
      /** Avancement du workflow (#234) ; absent hors workflow, ou serveur plus ancien. */
      readonly workflowProgress?: WorkflowProgress;
    }
  | {
      readonly kind: "skipped";
      readonly dueAt: number;
      readonly reason: RoutineSkipReason;
      readonly missedCount: number;
    };

/** Port sortant : `/api/routines` vu du navigateur (#122). */
export interface RoutineApi {
  list(): Promise<Result<RoutineListing[], CompanyApiFailure>>;
  create(request: RoutineRequest): Promise<Result<RoutineListing, CompanyApiFailure>>;
  update(id: Id, changes: RoutineChanges): Promise<Result<RoutineListing, CompanyApiFailure>>;
  remove(id: Id): Promise<Result<void, CompanyApiFailure>>;
  /** « Lancer une fois pour essayer » : crée tout de suite la tâche, sans toucher à la prochaine échéance. */
  runNow(id: Id): Promise<Result<TaskView, CompanyApiFailure>>;
  /** Les `limit` dernières exécutions et échéances ignorées, la plus récente d'abord. */
  history(id: Id, limit: number): Promise<Result<RoutineRun[], CompanyApiFailure>>;
}
