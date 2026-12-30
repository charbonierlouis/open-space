import type { OrganisationError } from "../../domain/errors";

/** Codes propres au transport HTTP (le reste vient du domaine). */
type TransportErrorCode =
  | "bad_request"
  | "forbidden_host"
  | "forbidden_origin"
  | "payload_too_large"
  | "unsupported_media_type"
  | "internal_error"
  | "rate_limited"
  | "api_disabled";

export type ApiErrorCode = OrganisationError["code"] | TransportErrorCode;

/** Table exhaustive code → statut HTTP (une erreur de type signale tout code oublié). */
export const API_ERROR_STATUS: Record<ApiErrorCode, number> = {
  bad_request: 400,
  forbidden_host: 403,
  forbidden_origin: 403,
  unauthenticated: 401,
  not_found: 404,
  office_full: 409,
  profile_already_hired: 409,
  seats_below_headcount: 409,
  office_not_empty: 409,
  agent_has_open_tasks: 409,
  invalid_transition: 409,
  question_not_pending: 409,
  task_not_paused: 409,
  no_free_seat: 409,
  task_not_editable: 409,
  task_in_progress: 409,
  task_claimed: 409,
  company_not_empty: 409,
  workflow_builtin: 409,
  workflow_not_launchable: 409,
  workflow_run_active: 409,
  tool_exists: 409,
  conversation_closed: 409,
  proposal_decided: 409,
  guideline_limit_reached: 409,
  group_name_taken: 409,
  group_has_open_tasks: 409,
  office_without_project: 409,
  slot_taken: 409,
  break_room_exists: 409,
  company_already_owned: 409,
  ceo_office_locked: 409,
  ceo_office_no_hiring: 409,
  ceo_office_exists: 409,
  ceo_locked: 409,
  agent_already_restricted: 409,
  agent_not_restricted: 409,
  agent_not_duplicable: 409,
  agent_name_taken: 409,
  task_not_with_ceo: 409,
  slot_not_adjacent: 422,
  floor_full: 409,
  payload_too_large: 413,
  unsupported_media_type: 415,
  invalid: 422,
  unknown_reference: 422,
  agent_not_in_office: 422,
  internal_error: 500,
  rate_limited: 429,
  api_disabled: 503,
};

/** Réponse JSON sans mise en cache (lectures comme erreurs : les données changent). */
export function jsonResponse(status: number, body: unknown, headers: HeadersInit = {}): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** Corps d'erreur `{ error: { code, message, field? } }` : message en français, sans écho de valeur. */
export function apiError(code: ApiErrorCode, message: string, field?: string): Response {
  return jsonResponse(API_ERROR_STATUS[code], {
    error: { code, message, ...(field === undefined ? {} : { field }) },
  });
}

/** 429 `rate_limited` avec `Retry-After` (secondes) : la limite du nombre de requêtes est atteinte. */
export function rateLimitedResponse(retryAfterSeconds: number): Response {
  return jsonResponse(
    API_ERROR_STATUS.rate_limited,
    { error: { code: "rate_limited", message: "Trop de requêtes : réessayez dans un instant." } },
    { "Retry-After": String(retryAfterSeconds) },
  );
}

export function organisationErrorResponse(error: OrganisationError): Response {
  return "field" in error
    ? apiError(error.code, error.message, error.field)
    : apiError(error.code, error.message);
}
