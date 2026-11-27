import type {
  AgentRevisionRequest,
  HireAgentRequest,
  OrganisationApi,
  OrganisationApiFailure,
} from "@/features/organisation/application/organisation-api";
import type { TaskAssignment } from "@/features/organisation/domain/dispatch";
import type { AliveSession } from "@/features/organisation/domain/task";
import type { TaskLifecycleEvent } from "@/features/organisation/domain/task-lifecycle";
import { updateAgent as applyAgentChanges, type Agent } from "@/features/organisation/domain/agent";
import { DEFAULT_AMBIANCE, isAmbiance } from "@/features/organisation/domain/ambiance";
import { chooseSlot, freeSlots, type FloorSlot } from "@/features/organisation/domain/floor-slot";
import {
  updateOffice as applyOfficeChanges,
  type Office,
  type OfficeChanges,
  type OfficeDraft,
} from "@/features/organisation/domain/office";
import type { OrganisationError } from "@/features/organisation/domain/errors";
import { uniqueAgentName } from "@/features/organisation/domain/agent-naming";
import { err, ok, type Result } from "@/features/organisation/domain/result";
import { ensureAgentIdle, ensureSeatAvailable } from "@/features/organisation/domain/staffing";

const NOT_FOUND: OrganisationApiFailure = {
  kind: "rejected",
  code: "not_found",
  message: "Bureau introuvable.",
};

const NOT_FOUND_AGENT: OrganisationApiFailure = {
  kind: "rejected",
  code: "not_found",
  message: "Agent introuvable.",
};
const UNKNOWN_OFFICE: OrganisationApiFailure = {
  kind: "rejected",
  code: "unknown_reference",
  message: "Bureau introuvable.",
  field: "officeId",
};

/** Erreur du domaine → refus du port (comme l'adapter `fetch` : code, message, champ éventuel). */
function refusal(error: OrganisationError): OrganisationApiFailure {
  return {
    kind: "rejected",
    code: error.code,
    message: error.message,
    ...("field" in error ? { field: error.field } : {}),
  };
}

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
  /** Panne de `updateOffice` (la modification n'est pas appliquée). */
  updateFailure: OrganisationApiFailure | null = null;
  readonly updated: { id: string; changes: OfficeChanges }[] = [];
  /** Panne de `closeOffice` (le bureau n'est pas fermé). */
  closeFailure: OrganisationApiFailure | null = null;
  readonly closed: string[] = [];
  /** Panne de `hireAgent`. */
  hireFailure: OrganisationApiFailure | null = null;
  /** Avec `hireFailure` : l'agent est quand même recruté côté serveur (délai dépassé, 201 perdu). */
  hiredDespiteFailure = false;
  readonly hired: HireAgentRequest[] = [];
  /** Panne de `reviseAgent` (rien n'est modifié). */
  reviseFailure: OrganisationApiFailure | null = null;
  readonly revised: { id: string; revision: AgentRevisionRequest }[] = [];
  /** Panne de `dismissAgent` (l'agent n'est pas renvoyé). */
  dismissFailure: OrganisationApiFailure | null = null;
  readonly dismissed: string[] = [];
  /** Agents qui ont des tâches à faire ou en cours côté serveur : déplacement et renvoi refusés. */
  busyAgentIds = new Set<string>();
  listOfficesCalls = 0;
  /** Événements relayés (`relayLifecycleEvent`), dans l'ordre. */
  readonly relayed: TaskLifecycleEvent[] = [];
  /** Panne du relais (l'événement est tout de même enregistré dans `relayed`). */
  relayFailure: OrganisationApiFailure | null = null;
  /** Issue renvoyée par un relais réussi. */
  relayOutcome: "applied" | "ignored" = "applied";
  /** Affectations que `claimTasks` servira (dans la limite de la capacité), puis retirera. */
  assignable: TaskAssignment[] = [];
  /** Panne de `claimTasks` (les affectations ne sont pas consommées). */
  claimFailure: OrganisationApiFailure | null = null;
  /** Capacités demandées à `claimTasks`, dans l'ordre. */
  readonly claimRequests: number[] = [];
  /** Tâches que `reconcile` déclarera perdues. */
  lostTaskIds: string[] = [];
  /** Panne de `reconcile`. */
  reconcileFailure: OrganisationApiFailure | null = null;
  /** Listes de sessions vivantes rapportées à `reconcile`, dans l'ordre. */
  readonly reconciled: (readonly AliveSession[])[] = [];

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

  /** Comme l'API réelle : bureau inconnu `not_found`, saisie invalide `invalid` (champ), sinon modifié. */
  async updateOffice(
    id: string,
    changes: OfficeChanges,
  ): Promise<Result<Office, OrganisationApiFailure>> {
    this.updated.push({ id, changes });
    if (this.updateFailure) return err(this.updateFailure);
    const index = this.offices.findIndex((office) => office.id === id);
    const office = this.offices[index];
    if (!office) return err(NOT_FOUND);
    const updated = applyOfficeChanges(office, changes, 1);
    if (!updated.ok) {
      const { error } = updated;
      return err({
        kind: "rejected",
        code: error.code,
        message: error.message,
        ...("field" in error ? { field: error.field } : {}),
      });
    }
    this.offices[index] = updated.value;
    return ok(updated.value);
  }

  /** Comme l'API réelle : bureau inconnu `not_found`, bureau occupé `office_not_empty`, sinon fermé. */
  async closeOffice(id: string): Promise<Result<void, OrganisationApiFailure>> {
    this.closed.push(id);
    if (this.closeFailure) return err(this.closeFailure);
    if (!this.offices.some((office) => office.id === id)) return err(NOT_FOUND);
    if (this.agents.some((agent) => agent.officeId === id)) {
      return err({
        kind: "rejected",
        code: "office_not_empty",
        message: "Le bureau a encore des agents ou des tâches.",
      });
    }
    this.offices = this.offices.filter((office) => office.id !== id);
    return ok(undefined);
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

  /**
   * Comme l'API réelle (`ReviseAgent`, atomique) : agent inconnu `not_found`, bureau cible inconnu
   * `unknown_reference`, agent occupé `agent_has_open_tasks` (déplacement), bureau plein `office_full`,
   * saisie invalide `invalid` ; sinon la configuration et le bureau changent ensemble.
   */
  async reviseAgent(
    id: string,
    revision: AgentRevisionRequest,
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    this.revised.push({ id, revision });
    if (this.reviseFailure) return err(this.reviseFailure);
    const index = this.agents.findIndex((agent) => agent.id === id);
    const agent = this.agents[index];
    if (!agent) return err(NOT_FOUND_AGENT);
    const { officeId } = revision;
    if (officeId !== undefined && officeId !== agent.officeId) {
      const office = this.offices.find((known) => known.id === officeId);
      if (!office) return err(UNKNOWN_OFFICE);
      const idle = ensureAgentIdle(this.busyAgentIds.has(id) ? 1 : 0);
      if (!idle.ok) return err(refusal(idle.error));
      const seat = ensureSeatAvailable(
        office,
        this.agents.filter((other) => other.officeId === office.id).length,
      );
      if (!seat.ok) return err(refusal(seat.error));
    }
    const updated =
      Object.keys(revision.changes).length === 0
        ? ok(agent)
        : applyAgentChanges(agent, revision.changes, 1);
    if (!updated.ok) return err(refusal(updated.error));
    const revised: Agent = { ...updated.value, officeId: officeId ?? agent.officeId };
    this.agents[index] = revised;
    return ok(revised);
  }

  /** Comme l'API réelle : agent inconnu `not_found`, agent occupé `agent_has_open_tasks`, sinon renvoyé. */
  async dismissAgent(id: string): Promise<Result<void, OrganisationApiFailure>> {
    this.dismissed.push(id);
    if (this.dismissFailure) return err(this.dismissFailure);
    if (!this.agents.some((agent) => agent.id === id)) return err(NOT_FOUND_AGENT);
    const idle = ensureAgentIdle(this.busyAgentIds.has(id) ? 1 : 0);
    if (!idle.ok) return err(refusal(idle.error));
    this.agents = this.agents.filter((agent) => agent.id !== id);
    return ok(undefined);
  }

  async relayLifecycleEvent(
    event: TaskLifecycleEvent,
  ): Promise<Result<{ readonly outcome: "applied" | "ignored" }, OrganisationApiFailure>> {
    this.relayed.push(event);
    return this.relayFailure ? err(this.relayFailure) : ok({ outcome: this.relayOutcome });
  }

  async claimTasks(
    capacity: number,
  ): Promise<Result<readonly TaskAssignment[], OrganisationApiFailure>> {
    this.claimRequests.push(capacity);
    if (this.claimFailure) return err(this.claimFailure);
    return ok(this.assignable.splice(0, capacity));
  }

  async reconcile(
    alive: readonly AliveSession[],
  ): Promise<Result<{ readonly lost: readonly string[] }, OrganisationApiFailure>> {
    this.reconciled.push(alive);
    return this.reconcileFailure ? err(this.reconcileFailure) : ok({ lost: [...this.lostTaskIds] });
  }
}
