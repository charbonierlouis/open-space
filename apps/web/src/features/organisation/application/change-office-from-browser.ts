import type { Id } from "@open-space/shared/domain";
import { checkOfficeChanges, type Office, type OfficeChanges } from "../domain/office";
import { checkOfficeGuidelineText } from "../domain/office-guideline";
import { err, ok, type Result } from "../domain/result";
import type { OpenOfficeFailure } from "./open-office-from-browser";
import type { OrganisationApi, OrganisationApiFailure } from "./organisation-api";

/** Échec d'une modification de bureau : mêmes cas qu'à l'ouverture (validation, refus, panne, pas prêt). */
export type ChangeOfficeFailure = OpenOfficeFailure;

/** Échec d'une écriture de consigne (#445) : `message` affichable quand le texte est invalide. */
export type OfficeGuidelineFailure =
  | { readonly kind: "invalid"; readonly message: string }
  | Exclude<ChangeOfficeFailure, { kind: "invalid" }>;

type Written = Result<Office, OfficeGuidelineFailure>;

function toRejection(failure: OrganisationApiFailure) {
  if (failure.kind === "unavailable") return failure;
  return {
    kind: "rejected" as const,
    code: failure.code,
    message: failure.message,
    ...(failure.field === undefined ? {} : { field: failure.field }),
  };
}

/**
 * Cas d'usage (navigateur) : modifier un bureau (renommer, changer d'ambiance, consignes). Le domaine filtre la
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
    return updated.ok ? ok(updated.value) : err(toRejection(updated.error));
  }

  addGuideline(officeId: Id, text: string): Promise<Written> {
    return this.writeText(text, (checked) => this.api.addOfficeGuideline(officeId, checked));
  }

  reviseGuideline(officeId: Id, guidelineId: Id, text: string): Promise<Written> {
    return this.writeText(text, (checked) =>
      this.api.reviseOfficeGuideline(officeId, guidelineId, checked),
    );
  }

  async removeGuideline(officeId: Id, guidelineId: Id): Promise<Written> {
    const removed = await this.api.removeOfficeGuideline(officeId, guidelineId);
    return removed.ok ? ok(removed.value) : err(toRejection(removed.error));
  }

  /** Le domaine filtre le texte avant l'envoi ; l'API reste l'autorité. */
  private async writeText(
    text: string,
    send: (checked: string) => Promise<Result<Office, OrganisationApiFailure>>,
  ): Promise<Written> {
    const checked = checkOfficeGuidelineText(text);
    if (!checked.ok) return err({ kind: "invalid", message: checked.error.message });
    const written = await send(checked.value);
    return written.ok ? ok(written.value) : err(toRejection(written.error));
  }
}
