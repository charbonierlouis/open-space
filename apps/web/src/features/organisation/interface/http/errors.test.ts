import { describe, expect, it } from "vitest";
import { API_ERROR_STATUS, apiError, organisationErrorResponse, type ApiErrorCode } from "./errors";

describe("table code d'erreur → statut HTTP", () => {
  it("couvre exactement les codes de l'ADR avec le bon statut", () => {
    const expected: Record<ApiErrorCode, number> = {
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
    expect(API_ERROR_STATUS).toEqual(expected);
  });
});

describe("apiError", () => {
  it("produit { error: { code, message, field? } } sans mise en cache", async () => {
    const response = apiError("invalid", "Message.", "seats");
    expect(response.status).toBe(422);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({
      error: { code: "invalid", message: "Message.", field: "seats" },
    });
  });

  it("omet field quand il n'y en a pas", async () => {
    expect(await apiError("not_found", "Absent.").json()).toEqual({
      error: { code: "not_found", message: "Absent." },
    });
  });
});

describe("organisationErrorResponse", () => {
  it("traduit une erreur du domaine (statut, code, champ, message)", async () => {
    const response = organisationErrorResponse({
      code: "unknown_reference",
      field: "officeId",
      message: "Bureau introuvable.",
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: { code: "unknown_reference", message: "Bureau introuvable.", field: "officeId" },
    });
  });

  it("traduit un conflit en 409", () => {
    expect(organisationErrorResponse({ code: "office_full", message: "Plein." }).status).toBe(409);
  });
});
