import {
  checkOfficeDraft,
  type Office,
  type OfficeDraft,
  type OfficeDraftErrors,
} from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import type { OrganisationApi } from "./organisation-api";

/** Échec d'ouverture d'un bureau, affichable par le formulaire. */
export type OpenOfficeFailure =
  | { readonly kind: "invalid"; readonly errors: OfficeDraftErrors }
  | {
      readonly kind: "rejected";
      /** Code métier du refus (ex. `slot_taken`, `slot_not_adjacent`). */
      readonly code: string;
      readonly message: string;
      readonly field?: string;
    }
  | { readonly kind: "unavailable" }
  /** Les données ne sont pas prêtes (chargement, indisponibles) : aucun appel n'a été fait. */
  | { readonly kind: "not_ready" };

/**
 * Cas d'usage (navigateur) : ouvrir un bureau. Les règles du domaine filtrent d'abord la saisie (pas
 * d'aller-retour pour une faute évidente) ; l'API reste l'autorité et peut encore refuser.
 */
export class OpenOfficeFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async execute(draft: OfficeDraft): Promise<Result<Office, OpenOfficeFailure>> {
    const checked = checkOfficeDraft(draft);
    if (!checked.ok) return err({ kind: "invalid", errors: checked.error });
    const created = await this.api.createOffice(checked.value);
    if (created.ok) return ok(created.value);
    const failure = created.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
