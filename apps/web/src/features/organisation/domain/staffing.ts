import { conflict, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

const OK = ok(undefined);

/** Recruter ou déplacer vers un bureau : il faut une place libre (effectif < places). */
export function ensureSeatAvailable(
  office: { readonly seats: number },
  headcount: number,
): Result<void, OrganisationError> {
  return headcount >= office.seats
    ? conflict("office_full", "Le bureau n'a plus de place libre.")
    : OK;
}

/** Réduire les places : jamais sous l'effectif actuel. */
export function ensureSeatsCoverHeadcount(
  seats: number,
  headcount: number,
): Result<void, OrganisationError> {
  return seats < headcount
    ? conflict("seats_below_headcount", "Le bureau compte plus d'agents que de places demandées.")
    : OK;
}

/** Fermer un bureau : refusé s'il reste des agents ou des tâches. */
export function ensureOfficeCanClose(content: {
  readonly agents: number;
  readonly tasks: number;
}): Result<void, OrganisationError> {
  return content.agents > 0 || content.tasks > 0
    ? conflict("office_not_empty", "Le bureau a encore des agents ou des tâches.")
    : OK;
}

/** Déplacer ou congédier un agent : refusé s'il a des tâches à faire ou en cours. */
export function ensureAgentIdle(openTasks: number): Result<void, OrganisationError> {
  return openTasks > 0
    ? conflict("agent_has_open_tasks", "L'agent a encore des tâches à faire ou en cours.")
    : OK;
}

/** Changer le dossier de travail d'un bureau : refusé tant qu'une de ses tâches est en cours. */
export function ensureNoTaskInProgress(inProgress: number): Result<void, OrganisationError> {
  return inProgress > 0
    ? conflict(
        "task_in_progress",
        "Le dossier de travail ne peut pas changer pendant qu'une tâche du bureau est en cours.",
      )
    : OK;
}
