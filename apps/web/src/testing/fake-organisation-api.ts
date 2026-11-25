import type {
  OrganisationApi,
  OrganisationApiFailure,
} from "@/features/organisation/application/organisation-api";
import type { Agent } from "@/features/organisation/domain/agent";
import type { Office, OfficeDraft } from "@/features/organisation/domain/office";
import { err, ok, type Result } from "@/features/organisation/domain/result";

/** Faux en mémoire du port `OrganisationApi` : état modifiable, pannes à la demande, appels enregistrés. */
export class FakeOrganisationApi implements OrganisationApi {
  offices: Office[];
  agents: Agent[];
  /** Panne des lectures (`listOffices` et `listAgents`). */
  readFailure: OrganisationApiFailure | null = null;
  /** Panne de `createOffice`. */
  createFailure: OrganisationApiFailure | null = null;
  /** Avec `createFailure` : le bureau est quand même créé côté serveur (délai dépassé, 201 perdu). */
  createdDespiteFailure = false;
  readonly created: OfficeDraft[] = [];
  listOfficesCalls = 0;

  constructor(initial: { offices?: Office[]; agents?: Agent[] } = {}) {
    this.offices = [...(initial.offices ?? [])];
    this.agents = [...(initial.agents ?? [])];
  }

  async listOffices(): Promise<Result<readonly Office[], OrganisationApiFailure>> {
    this.listOfficesCalls += 1;
    return this.readFailure ? err(this.readFailure) : ok([...this.offices]);
  }

  async listAgents(): Promise<Result<readonly Agent[], OrganisationApiFailure>> {
    return this.readFailure ? err(this.readFailure) : ok([...this.agents]);
  }

  async createOffice(draft: OfficeDraft): Promise<Result<Office, OrganisationApiFailure>> {
    this.created.push(draft);
    if (this.createFailure && !this.createdDespiteFailure) return err(this.createFailure);
    const office: Office = {
      id: `office-${this.offices.length + 1}`,
      ...draft,
      createdAt: 1,
      updatedAt: 1,
    };
    this.offices.push(office);
    return this.createFailure ? err(this.createFailure) : ok(office);
  }
}
