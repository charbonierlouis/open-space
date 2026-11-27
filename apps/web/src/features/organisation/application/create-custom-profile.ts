import {
  createCustomProfile,
  type CustomProfile,
  type CustomProfileDraft,
} from "../domain/custom-profile";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : créer un profil d'agent personnalisé, enregistré dans le catalogue de l'entreprise. */
export class CreateCustomProfile {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(draft: CustomProfileDraft): Promise<Result<CustomProfile, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const created = createCustomProfile({ id: this.ids.newId(), now: this.clock.now() }, draft);
      if (!created.ok) return created;
      await tx.customProfiles.save(created.value);
      return ok(created.value);
    });
  }
}
