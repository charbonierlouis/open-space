import type { Id } from "@open-space/shared/domain";
import { checkGroupName, type AgentGroup, type AgentGroupDraft } from "../domain/agent-group";
import { err, type Result } from "../domain/result";
import type { OrganisationApi, OrganisationApiFailure } from "./organisation-api";

/** Échec d'une écriture de groupe : saisie refusée avant l'appel, refus ou panne de l'API, pas prêt. */
export type AgentGroupFailure =
  | { readonly kind: "invalid"; readonly field: string; readonly message: string }
  | OrganisationApiFailure
  | { readonly kind: "not_ready" };

type Written = Promise<Result<AgentGroup, AgentGroupFailure>>;

/**
 * Cas d'usage (navigateur) : créer, modifier et supprimer un groupe d'agents (#414). Le nom est
 * vérifié avec la règle du domaine avant l'envoi ; l'API reste l'autorité (nom pris, membres).
 */
export class AgentGroupsFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async create(officeId: Id, draft: AgentGroupDraft): Written {
    const name = checkGroupName(draft.name);
    if (!name.ok) return err(invalidName(name.error.message));
    return this.api.createGroup(officeId, { ...draft, name: name.value });
  }

  async update(groupId: Id, changes: Partial<AgentGroupDraft>): Written {
    if (changes.name === undefined) return this.api.updateGroup(groupId, changes);
    const name = checkGroupName(changes.name);
    if (!name.ok) return err(invalidName(name.error.message));
    return this.api.updateGroup(groupId, { ...changes, name: name.value });
  }

  remove(groupId: Id): Promise<Result<void, AgentGroupFailure>> {
    return this.api.deleteGroup(groupId);
  }
}

const invalidName = (message: string): AgentGroupFailure => ({
  kind: "invalid",
  field: "name",
  message,
});
