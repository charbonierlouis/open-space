import type { Id } from "@open-space/shared/domain";
import { err, ok, type Result } from "../domain/result";
import { ensureOfficeCanClose } from "../domain/staffing";
import type { ChangeOfficeFailure } from "./change-office-from-browser";
import type { OrganisationApi } from "./organisation-api";

/**
 * Cas d'usage (navigateur) : fermer un bureau vide. La règle du domaine (`ensureOfficeCanClose`)
 * s'applique d'abord à ce que le navigateur connaît, les agents ; les tâches ne sont connues que du
 * serveur, qui reste l'autorité et dont le refus est transmis tel quel.
 */
export class CloseOfficeFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async execute(officeId: Id, knownAgents: number): Promise<Result<void, ChangeOfficeFailure>> {
    const closable = ensureOfficeCanClose({ agents: knownAgents, tasks: 0 });
    if (!closable.ok) {
      return err({ kind: "rejected", code: closable.error.code, message: closable.error.message });
    }
    const closed = await this.api.closeOffice(officeId);
    if (closed.ok) return ok(undefined);
    const failure = closed.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
