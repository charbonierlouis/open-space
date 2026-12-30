import { err, type Result } from "./result";

/** Codes d'erreur métier sans champ associé. */
export type ConflictCode =
  | "office_full"
  | "profile_already_hired"
  | "seats_below_headcount"
  | "office_not_empty"
  | "agent_has_open_tasks"
  | "invalid_transition"
  | "question_not_pending"
  | "task_not_paused"
  | "no_free_seat"
  | "task_not_editable"
  | "task_in_progress"
  | "task_claimed"
  | "agent_not_in_office"
  | "office_without_project"
  | "slot_taken"
  | "slot_not_adjacent"
  | "floor_full"
  | "break_room_exists"
  | "company_already_owned"
  | "ceo_office_locked"
  | "ceo_office_no_hiring"
  | "ceo_office_exists"
  | "ceo_locked"
  | "agent_already_restricted"
  | "agent_not_restricted"
  | "agent_not_duplicable"
  | "agent_name_taken"
  | "task_not_with_ceo"
  | "company_not_empty"
  | "workflow_builtin"
  | "workflow_not_launchable"
  | "workflow_run_active"
  | "tool_exists"
  | "conversation_closed"
  | "proposal_decided"
  | "guideline_limit_reached"
  | "group_name_taken"
  | "group_has_open_tasks";

/** Erreurs du contexte Organisation (valeurs, jamais d'exception) ; traduites en HTTP par l'interface. */
export type OrganisationError =
  | { readonly code: "invalid"; readonly field: string; readonly message: string }
  | { readonly code: "unknown_reference"; readonly field: string; readonly message: string }
  | { readonly code: "not_found"; readonly message: string }
  | { readonly code: "unauthenticated"; readonly message: string }
  | { readonly code: ConflictCode; readonly message: string };

export const invalid = (field: string, message: string): Result<never, OrganisationError> =>
  err({ code: "invalid", field, message });

export const unknownReference = (
  field: string,
  message: string,
): Result<never, OrganisationError> => err({ code: "unknown_reference", field, message });

export const notFound = (message: string): Result<never, OrganisationError> =>
  err({ code: "not_found", message });

export const conflict = (code: ConflictCode, message: string): Result<never, OrganisationError> =>
  err({ code, message });

/** Aucun utilisateur connecté : l'interface répond 401 (jamais d'accès sans identité). */
export const unauthenticated = (): Result<never, OrganisationError> =>
  err({ code: "unauthenticated", message: "Authentification requise." });
