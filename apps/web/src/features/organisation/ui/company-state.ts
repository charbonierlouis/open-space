import type { Result } from "../domain/result";
import type { CompanyApiFailure, CompanyView } from "../application/company-api";
import type { LoadedCompany, Welcome } from "../application/load-company";

/**
 * État de l'entreprise de la session côté navigateur.
 * - `loading` : `GET /api/company` en cours (premier appel) ;
 * - `ready` : entreprise retrouvée, avec l'annonce à faire éventuelle ;
 * - `signed-out` : 401, retour à la page de connexion ;
 * - `session-invalid` : 401 persistant malgré une session Clerk active (déjà renvoyé vers la
 *   connexion une fois) : message et déconnexion, sans nouvelle redirection ;
 * - `unavailable` : API indisponible (l'application montre son propre état « indisponible »).
 */
export type CompanyState =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly company: CompanyView; readonly welcome: Welcome | null }
  | { readonly status: "signed-out" }
  | { readonly status: "session-invalid" }
  | { readonly status: "unavailable" };

export type CompanyAction =
  | { readonly type: "loaded"; readonly result: Result<LoadedCompany, CompanyApiFailure> }
  | { readonly type: "session-invalid" }
  | { readonly type: "renamed"; readonly company: CompanyView }
  /** Un réglage de l'entreprise a changé (ex. « Laisser le CEO confier directement »). */
  | { readonly type: "updated"; readonly company: CompanyView }
  | { readonly type: "welcome-acknowledged" };

export const INITIAL_COMPANY_STATE: CompanyState = { status: "loading" };

export function companyReducer(state: CompanyState, action: CompanyAction): CompanyState {
  switch (action.type) {
    case "loaded": {
      const { result } = action;
      if (result.ok) return { status: "ready", ...result.value };
      return result.error.kind === "unauthenticated"
        ? { status: "signed-out" }
        : { status: "unavailable" };
    }
    case "session-invalid":
      return { status: "session-invalid" };
    case "renamed":
    case "updated":
      return state.status === "ready" ? { ...state, company: action.company } : state;
    case "welcome-acknowledged":
      return state.status === "ready" ? { ...state, welcome: null } : state;
  }
}

/** L'application (scène, données) ne se monte qu'une fois l'entreprise connue : aucune donnée sans session. */
export function rendersApp(state: CompanyState): boolean {
  return state.status === "ready" || state.status === "unavailable";
}
