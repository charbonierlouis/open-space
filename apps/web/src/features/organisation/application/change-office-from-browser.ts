import type { Id } from "@open-space/shared/domain";
import { checkOfficeChanges, type Office, type OfficeChanges } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import type { OpenOfficeFailure } from "./open-office-from-browser";
import type { OrganisationApi } from "./organisation-api";

/** Échec d'une modification de bureau : mêmes cas qu'à l'ouverture (validation, refus, panne, pas prêt). */
export type ChangeOfficeFailure = OpenOfficeFailure;

/**
 * Cas d'usage (navigateur) : modifier un bureau (renommer, changer d'ambiance). Le domaine filtre la
 * saisie avant l'envoi ; l'API reste l'autorité (bureau disparu, places sous l'effectif…).
 */
export class ChangeOfficeFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async execute(
    officeId: Id,
    changes: OfficeChanges,
  ): Promise<Result<Office, ChangeOfficeFailure>> {
    const checked = checkOfficeChanges(changes);
    if (!checked.ok) return err({ kind: "invalid", errors: checked.error });
    const updated = await this.api.updateOffice(officeId, checked.value);
    if (updated.ok) return ok(updated.value);
    const failure = updated.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
