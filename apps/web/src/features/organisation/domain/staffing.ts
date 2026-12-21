import type { Agent } from "./agent";
import { ensureAgentNotCeo, ensureOfficeNotCeo } from "./ceo";
import { conflict, type OrganisationError } from "./errors";
import type { Office } from "./office";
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

/**
 * Un profil (catalogue intégré ou personnalisé) n'est embauché qu'une fois par entreprise (#299) :
 * refus si un agent vient déjà de ce profil, où qu'il soit installé. Un agent sans profil
 * (`profileId` nul : fiche libre, agent de départ, agent d'avant) n'est jamais refusé.
 */
export function ensureProfileNotHired(
  profileId: string | null,
  agents: readonly Pick<Agent, "profileId">[],
): Result<void, OrganisationError> {
  return profileId !== null && agents.some((agent) => agent.profileId === profileId)
    ? conflict("profile_already_hired", "Ce profil est déjà embauché dans votre entreprise.")
    : OK;
}

/** Postes sans agent d'un bureau (jamais négatif). */
export function freeSeats(office: { readonly seats: number }, headcount: number): number {
  return Math.max(0, office.seats - headcount);
}

/** Réduire les places : jamais sous l'effectif actuel. */
export function ensureSeatsCoverHeadcount(
  seats: number,
  headcount: number,
): Result<void, OrganisationError> {
  return seats < headcount
    ? conflict("seats_below_headcount", "Le bureau compte plus d'agents que de postes demandés.")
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

/** Fermer un bureau : jamais celui du CEO, puis `ensureOfficeCanClose`. */
export function ensureOfficeMayClose(
  office: Pick<Office, "kind">,
  content: { readonly agents: number; readonly tasks: number },
): Result<void, OrganisationError> {
  const editable = ensureOfficeNotCeo(office);
  return editable.ok ? ensureOfficeCanClose(content) : editable;
}

/** Renvoyer un agent : jamais le CEO, puis `ensureAgentIdle`. */
export function ensureAgentMayBeDismissed(
  agent: Pick<Agent, "kind">,
  openTasks: number,
): Result<void, OrganisationError> {
  const dismissable = ensureAgentNotCeo(agent);
  return dismissable.ok ? ensureAgentIdle(openTasks) : dismissable;
}

/** Déplacer ou congédier un agent : refusé s'il a des tâches à faire ou en cours. */
export function ensureAgentIdle(openTasks: number): Result<void, OrganisationError> {
  return openTasks > 0
    ? conflict("agent_has_open_tasks", "L'agent a encore des tâches à faire ou en cours.")
    : OK;
}

/**
 * Changer le dossier de travail d'un bureau : refusé tant qu'une de ses tâches est **engagée**,
 * c'est-à-dire `in_progress`, ou `todo` avec un agent affecté (elle a pu être envoyée au bridge,
 * avec l'ancien dossier, avant que `task.started` ne soit relayé).
 */
export function ensureNoTaskEngaged(engaged: number): Result<void, OrganisationError> {
  return engaged > 0
    ? conflict(
        "task_in_progress",
        "Le projet ne peut pas changer tant qu'une tâche du bureau est en cours ou affectée à un agent.",
      )
    : OK;
}
