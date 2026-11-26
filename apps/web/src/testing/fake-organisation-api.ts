import type {
  HireAgentRequest,
  OrganisationApi,
  OrganisationApiFailure,
} from "@/features/organisation/application/organisation-api";
import type { Agent } from "@/features/organisation/domain/agent";
import { DEFAULT_AMBIANCE, isAmbiance } from "@/features/organisation/domain/ambiance";
import { chooseSlot, freeSlots, type FloorSlot } from "@/features/organisation/domain/floor-slot";
import type { Office, OfficeDraft } from "@/features/organisation/domain/office";
import { uniqueAgentName } from "@/features/organisation/domain/agent-naming";
import { err, ok, type Result } from "@/features/organisation/domain/result";
import { ensureSeatAvailable } from "@/features/organisation/domain/staffing";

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
  /** Panne de `hireAgent`. */
  hireFailure: OrganisationApiFailure | null = null;
  /** Avec `hireFailure` : l'agent est quand même recruté côté serveur (délai dépassé, 201 perdu). */
  hiredDespiteFailure = false;
  readonly hired: HireAgentRequest[] = [];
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

  async listFreeSlots(): Promise<Result<readonly FloorSlot[], OrganisationApiFailure>> {
    return this.readFailure
      ? err(this.readFailure)
      : ok(freeSlots(this.offices.map((office) => office.slot)));
  }

  /** Comme l'API réelle : emplacement libre et voisin (ou premier libre), sinon refus `rejected`. */
  async createOffice(draft: OfficeDraft): Promise<Result<Office, OrganisationApiFailure>> {
    this.created.push(draft);
    if (this.createFailure && !this.createdDespiteFailure) return err(this.createFailure);
    if (draft.ambiance !== undefined && !isAmbiance(draft.ambiance)) {
      return err({
        kind: "rejected",
        code: "invalid",
        message: "Ambiance inconnue.",
        field: "ambiance",
      });
    }
    const slot = chooseSlot(
      this.offices.map((office) => office.slot),
      draft.slot,
    );
    if (!slot.ok) {
      return err({
        kind: "rejected",
        code: slot.error.code,
        message: slot.error.message,
        ...(slot.error.code === "invalid" ? { field: "slot" } : {}),
      });
    }
    const { slot: _requested, ambiance, ...fields } = draft;
    void _requested;
    const office: Office = {
      id: `office-${this.offices.length + 1}`,
      ...fields,
      slot: slot.value,
      ambiance: ambiance !== undefined && isAmbiance(ambiance) ? ambiance : DEFAULT_AMBIANCE,
      createdAt: 1,
      updatedAt: 1,
    };
    this.offices.push(office);
    return this.createFailure ? err(this.createFailure) : ok(office);
  }

  /** Comme l'API réelle : refuse un bureau inconnu ou plein (`office_full`), sinon crée l'agent. */
  async hireAgent(request: HireAgentRequest): Promise<Result<Agent, OrganisationApiFailure>> {
    this.hired.push(request);
    if (this.hireFailure && !this.hiredDespiteFailure) return err(this.hireFailure);
    const office = this.offices.find((known) => known.id === request.officeId);
    if (!office) {
      return err({
        kind: "rejected",
        code: "unknown_reference",
        message: "Bureau introuvable.",
        field: "officeId",
      });
    }
    const headcount = this.agents.filter((agent) => agent.officeId === office.id).length;
    const seat = ensureSeatAvailable(office, headcount);
    if (!seat.ok) {
      return err({ kind: "rejected", code: seat.error.code, message: seat.error.message });
    }
    // Comme le serveur : le nom est rendu unique dans le bureau, d'après ses agents réels.
    const name = uniqueAgentName(
      request.name,
      this.agents.filter((other) => other.officeId === office.id).map((other) => other.name),
    );
    const agent: Agent = {
      ...request,
      name,
      allowedTools: [...request.allowedTools],
      id: `agent-${this.agents.length + 1}`,
      createdAt: 1,
      updatedAt: 1,
    };
    this.agents.push(agent);
    return this.hireFailure ? err(this.hireFailure) : ok(agent);
  }
}
