import { officeActivity } from "../domain/activity";
import type { OrganisationError } from "../domain/errors";
import { openOffice, type Office, type OfficeDraft } from "../domain/office";
import type { Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/** Cas d'usage : ouvrir un bureau. */
export class OpenOffice {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: OfficeDraft): Promise<Result<Office, OrganisationError>> {
    return this.uow.run((tx) => this.executeIn(tx, input));
  }

  /** Dans la transaction d'un appelant (cas d'usage composé, ex. le seed). */
  async executeIn(
    tx: OrganisationTransaction,
    input: OfficeDraft,
  ): Promise<Result<Office, OrganisationError>> {
    const now = this.clock.now();
    const opened = openOffice({ id: this.ids.newId(), now }, input);
    if (!opened.ok) return opened;
    await tx.offices.save(opened.value);
    await recordActivity(tx, this.ids, officeActivity("office.opened", opened.value, now));
    return opened;
  }
}
