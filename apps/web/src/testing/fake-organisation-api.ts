import type { AgentCapability } from "@open-space/shared/domain";
import { modelChoiceToModel, type ModelChoice } from "@/features/organisation/domain/model-choice";
import { INHERIT_TOOL_ACCESS } from "@/features/organisation/domain/tool-access";
import { toTaskView } from "./to-task-view";
import type {
  AgentRevisionRequest,
  CeoAssignmentRequest,
  DeliverableFilters,
  DeliverablePage,
  HireAgentRequest,
  DuplicateAgentRequest,
  OrganisationApi,
  OrganisationApiFailure,
  TaskList,
  QuestionAnswerRequest,
  TaskCreationRequest,
  TaskStatusChange,
} from "@/features/organisation/application/organisation-api";
import type { TaskDeliverable } from "@/features/organisation/domain/deliverable";
import { delegateCeoTask } from "@/features/organisation/domain/ceo-decision";
import type { PendingQuestionItem } from "@/features/organisation/application/list-pending-questions";
import { buildCeoTeam, type CeoTeamMember } from "@/features/organisation/domain/ceo-team";
import { answerQuestion } from "@/features/organisation/domain/task-question";
import type { TaskAssignment, TaskResumption } from "@/features/organisation/domain/dispatch";
import {
  approveTask,
  assignTask as applyTaskAssignment,
  assignTaskToGroup as applyGroupAssignment,
  createTask as buildTask,
  ensureTaskDeletable,
  resetTask,
  retryTask,
  reworkTask,
  updateTask as applyTaskChanges,
  type AliveSession,
  type ReportedSession,
  type Task,
  type TaskDraft,
  type TaskView,
} from "@/features/organisation/domain/task";
import type { TaskLifecycleEvent } from "@/features/organisation/domain/task-lifecycle";
import {
  hireAgent as domainHireAgent,
  duplicateAgent,
  restrictAgent as applyRestriction,
  alwaysAllow as applyAlwaysAllow,
  setAgentSkillLevels as applySkillLevels,
  setAgentPermissions as applyPermissions,
  updateAgent as applyAgentChanges,
  type Agent,
} from "@/features/organisation/domain/agent";
import {
  createAgentGroup,
  ensureGroupDeletable,
  reviseAgentGroup,
  type AgentGroup,
  type AgentGroupDraft,
} from "@/features/organisation/domain/agent-group";
import {
  ensureNameAvailable,
  reservedAgentNames,
} from "@/features/organisation/domain/agent-name-proposal";
import { resolveToolIds } from "@/features/organisation/domain/tool-access";
import {
  createCustomProfile as buildCustomProfile,
  customProfileToRecruitment,
  mergeCatalogue,
  type CustomProfile,
  type CustomProfileDraft,
} from "@/features/organisation/domain/custom-profile";
import {
  hireDraftOf,
  type RecruitmentProfile,
} from "@/features/organisation/domain/recruitment-catalogue";
import { DEFAULT_AMBIANCE, isAmbiance } from "@/features/organisation/domain/ambiance";
import {
  occupiedSlots,
  openBreakRoom,
  type BreakRoom,
} from "@/features/organisation/domain/break-room";
import { chooseSlot, freeSlots, type FloorSlot } from "@/features/organisation/domain/floor-slot";
import {
  updateOffice as applyOfficeChanges,
  type Office,
  type OfficeChanges,
  type OfficeDraft,
} from "@/features/organisation/domain/office";
import {
  addOfficeGuideline,
  removeOfficeGuideline,
  reviseOfficeGuideline,
} from "@/features/organisation/domain/office-guideline";
import type { OrganisationError } from "@/features/organisation/domain/errors";
import { uniqueAgentName } from "@/features/organisation/domain/agent-naming";
import { err, ok, type Result } from "@/features/organisation/domain/result";
import type { CapabilityLevels } from "@/features/organisation/domain/tool-policy";
import type { AlwaysAllowed } from "@/features/organisation/application/always-allow-tool";
import type { SkillLevels } from "@open-space/shared/domain";
import {
  ensureAgentIdle,
  ensureProfileNotHired,
  ensureSeatAvailable,
} from "@/features/organisation/domain/staffing";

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
const NOT_FOUND_TASK: OrganisationApiFailure = {
  kind: "rejected",
  code: "not_found",
  message: "Tâche introuvable.",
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
  /** Groupes d'agents côté serveur (#414), pannes de leur lecture et de leurs écritures. */
  groups: AgentGroup[];
  groupFailure: OrganisationApiFailure | null = null;
  groupWriteFailure: OrganisationApiFailure | null = null;
  /** Nombre d'écritures de groupe reçues. */
  groupWrites = 0;
  /** Tâches côté serveur (avec leur tentative : `listTasks` ne l'expose pas). */
  tasks: Task[];
  /** Panne des appels de tâche (lecture comprise) : rien n'est modifié. */
  taskFailure: OrganisationApiFailure | null = null;
  /** `listTasks` signale une liste tronquée (plafond de pages atteint). */
  tasksTruncated = false;
  private taskCounter = 0;
  /** Panne des lectures (`listOffices`, `listAgents`, `listTasks`). */
  readFailure: OrganisationApiFailure | null = null;
  /** Panne de `createOffice`. */
  createFailure: OrganisationApiFailure | null = null;
  /** Avec `createFailure` : le bureau est quand même créé côté serveur (délai dépassé, 201 perdu). */
  createdDespiteFailure = false;
  readonly created: OfficeDraft[] = [];
  /** Panne de `updateOffice` (la modification n'est pas appliquée). */
  updateFailure: OrganisationApiFailure | null = null;
  readonly updated: { id: string; changes: OfficeChanges }[] = [];
  /** Panne des écritures de consignes (#445), rien n'est modifié. */
  guidelineFailure: OrganisationApiFailure | null = null;
  /** Bureaux visés par les écritures de consignes, dans l'ordre. */
  readonly guidelineWrites: string[] = [];
  private guidelineCounter = 0;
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
  /** Livrables côté serveur (`listDeliverables` les filtre comme l'API). */
  deliverables: TaskDeliverable[] = [];
  /** Profils personnels côté serveur (`createCustomProfile` les ajoute). */
  customProfiles: CustomProfile[] = [];
  listOfficesCalls = 0;
  /** Salle de pause côté serveur (#250), et pannes de sa lecture et de ses écritures. */
  breakRoom: BreakRoom | null = null;
  breakRoomReadFailure: OrganisationApiFailure | null = null;
  breakRoomWriteFailure: OrganisationApiFailure | null = null;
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
  /** Sessions vivantes jointes à chaque `claimTasks`, dans l'ordre (`undefined` : champ omis). */
  readonly claimAlive: (readonly AliveSession[] | undefined)[] = [];
  /** Tâches que `reconcile` déclarera perdues. */
  lostTaskIds: string[] = [];
  /** Panne de `reconcile`. */
  reconcileFailure: OrganisationApiFailure | null = null;
  /** Listes de sessions vivantes rapportées à `reconcile`, dans l'ordre. */
  readonly reconciled: (readonly ReportedSession[])[] = [];

  constructor(
    initial: {
      offices?: Office[];
      agents?: Agent[];
      groups?: AgentGroup[];
      tasks?: Task[];
    } = {},
  ) {
    this.groups = [...(initial.groups ?? [])];
    this.offices = [...(initial.offices ?? [])];
    this.agents = [...(initial.agents ?? [])];
    this.tasks = [...(initial.tasks ?? [])];
  }

  async listOffices(): Promise<Result<readonly Office[], OrganisationApiFailure>> {
    this.listOfficesCalls += 1;
    return this.readFailure ? err(this.readFailure) : ok([...this.offices]);
  }

  async listAgents(): Promise<Result<readonly Agent[], OrganisationApiFailure>> {
    return this.readFailure ? err(this.readFailure) : ok([...this.agents]);
  }

  async listCatalogue(): Promise<Result<readonly RecruitmentProfile[], OrganisationApiFailure>> {
    return this.readFailure ? err(this.readFailure) : ok(mergeCatalogue(this.customProfiles));
  }

  async createCustomProfile(
    draft: CustomProfileDraft,
  ): Promise<Result<RecruitmentProfile, OrganisationApiFailure>> {
    const created = buildCustomProfile(
      { id: `profile-${this.customProfiles.length + 1}`, now: this.customProfiles.length + 1 },
      draft,
    );
    if (!created.ok) return err(refusal(created.error));
    this.customProfiles.push(created.value);
    return ok(customProfileToRecruitment(created.value));
  }

  async listFreeSlots(): Promise<Result<readonly FloorSlot[], OrganisationApiFailure>> {
    return this.readFailure
      ? err(this.readFailure)
      : ok(freeSlots(occupiedSlots(this.offices, this.breakRoom)));
  }

  async getBreakRoom(): Promise<Result<BreakRoom | null, OrganisationApiFailure>> {
    const failure = this.readFailure ?? this.breakRoomReadFailure;
    return failure ? err(failure) : ok(this.breakRoom);
  }

  async addBreakRoom(slot: FloorSlot): Promise<Result<BreakRoom, OrganisationApiFailure>> {
    if (this.breakRoomWriteFailure) return err(this.breakRoomWriteFailure);
    const offices = this.offices.map((office) => office.slot);
    const opened = openBreakRoom(this.breakRoom, offices, slot, 1);
    if (!opened.ok) return err(refusal(opened.error));
    this.breakRoom = opened.value;
    return ok(opened.value);
  }

  async removeBreakRoom(): Promise<Result<void, OrganisationApiFailure>> {
    if (this.breakRoomWriteFailure) return err(this.breakRoomWriteFailure);
    this.breakRoom = null;
    return ok(undefined);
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
    const slot = chooseSlot(occupiedSlots(this.offices, this.breakRoom), draft.slot);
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
      kind: "standard",
      ...fields,
      slot: slot.value,
      ambiance: ambiance !== undefined && isAmbiance(ambiance) ? ambiance : DEFAULT_AMBIANCE,
      toolAccess: INHERIT_TOOL_ACCESS,
      guidelines: [],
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

  async addOfficeGuideline(officeId: string, text: string) {
    const id = `guideline-${(this.guidelineCounter += 1)}`;
    return this.writeGuidelines(officeId, (office) => addOfficeGuideline(office, { id, text }, 1));
  }

  async reviseOfficeGuideline(officeId: string, guidelineId: string, text: string) {
    return this.writeGuidelines(officeId, (office) =>
      reviseOfficeGuideline(office, guidelineId, text, 1),
    );
  }

  async removeOfficeGuideline(officeId: string, guidelineId: string) {
    return this.writeGuidelines(officeId, (office) =>
      removeOfficeGuideline(office, guidelineId, 1),
    );
  }

  /** Comme l'API réelle : les règles du domaine, puis le bureau à jour. */
  private writeGuidelines(
    officeId: string,
    write: (office: Office) => ReturnType<typeof addOfficeGuideline>,
  ): Result<Office, OrganisationApiFailure> {
    this.guidelineWrites.push(officeId);
    if (this.guidelineFailure) return err(this.guidelineFailure);
    const index = this.offices.findIndex((office) => office.id === officeId);
    const office = this.offices[index];
    if (!office) return err(NOT_FOUND);
    const written = write(office);
    if (!written.ok) return err(refusal(written.error));
    this.offices[index] = written.value;
    return ok(written.value);
  }

  async listGroups(): Promise<Result<readonly AgentGroup[], OrganisationApiFailure>> {
    const failure = this.readFailure ?? this.groupFailure;
    return failure ? err(failure) : ok([...this.groups]);
  }

  async createGroup(officeId: string, draft: AgentGroupDraft) {
    return this.writeGroup(officeId, (context) =>
      createAgentGroup({ id: `group-${this.groups.length + 1}`, now: 1 }, draft, context),
    );
  }

  async updateGroup(groupId: string, changes: Partial<AgentGroupDraft>) {
    const group = this.groups.find((known) => known.id === groupId);
    return this.writeGroup(group?.officeId, (context) =>
      reviseAgentGroup(group!, changes, context, 1),
    );
  }

  /** Comme l'API réelle : les règles du domaine, puis le groupe à jour. */
  private writeGroup(
    officeId: string | undefined,
    write: (context: Parameters<typeof createAgentGroup>[2]) => ReturnType<typeof createAgentGroup>,
  ): Result<AgentGroup, OrganisationApiFailure> {
    this.groupWrites += 1;
    if (this.groupWriteFailure) return err(this.groupWriteFailure);
    const office = this.offices.find((known) => known.id === officeId);
    if (!office) return err(NOT_FOUND);
    const siblings = this.groups.filter((group) => group.officeId === office.id);
    const written = write({ office, siblings, agents: this.agents });
    if (!written.ok) return err(refusal(written.error));
    const known = this.groups.some((group) => group.id === written.value.id);
    this.groups = known
      ? this.groups.map((group) => (group.id === written.value.id ? written.value : group))
      : [...this.groups, written.value];
    return ok(written.value);
  }

  async deleteGroup(groupId: string): Promise<Result<void, OrganisationApiFailure>> {
    this.groupWrites += 1;
    if (this.groupWriteFailure) return err(this.groupWriteFailure);
    if (!this.groups.some((group) => group.id === groupId)) return err(NOT_FOUND);
    const deletable = ensureGroupDeletable(this.tasks.filter((task) => task.groupId === groupId));
    if (!deletable.ok) return err(refusal(deletable.error));
    this.groups = this.groups.filter((group) => group.id !== groupId);
    return ok(undefined);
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

  /** Panne de `duplicateAgent` ; avec `duplicatedDespiteFailure`, la copie est quand même créée. */
  duplicateFailure: OrganisationApiFailure | null = null;
  duplicatedDespiteFailure = false;
  readonly duplicated: { sourceId: string; request: DuplicateAgentRequest }[] = [];
  /** Outils de l'entreprise vus par la duplication (#444). */
  companyToolIds: string[] = [];

  /** Comme l'API réelle (`DuplicateAgent`) : mêmes règles du domaine, mêmes refus (#444). */
  async duplicateAgent(
    sourceId: string,
    request: DuplicateAgentRequest,
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    this.duplicated.push({ sourceId, request });
    if (this.duplicateFailure && !this.duplicatedDespiteFailure) return err(this.duplicateFailure);
    const office = this.offices.find((known) => known.id === request.officeId);
    if (!office) {
      return err({
        kind: "rejected",
        code: "unknown_reference",
        message: "Bureau introuvable.",
        field: "officeId",
      });
    }
    const source = this.agents.find((agent) => agent.id === sourceId);
    if (!source) {
      return err({ kind: "rejected", code: "not_found", message: "Cet agent n'existe plus." });
    }
    const { name, color, model, toolAccess } = request;
    const copy = duplicateAgent(
      { id: `agent-${this.agents.length + 1}`, now: 1 },
      source,
      {
        name,
        color,
        ...(model === undefined ? {} : { model }),
        ...(toolAccess === undefined ? {} : { toolAccess }),
      },
      office,
      resolveToolIds(office.toolAccess, this.companyToolIds),
    );
    if (!copy.ok) return err(refusal(copy.error));
    const seat = ensureSeatAvailable(
      office,
      this.agents.filter((agent) => agent.officeId === office.id).length,
    );
    if (!seat.ok) return err(refusal(seat.error));
    const free = ensureNameAvailable(
      copy.value.name,
      reservedAgentNames(this.agents, this.customProfiles.map(customProfileToRecruitment)),
    );
    if (!free.ok) return err(refusal(free.error));
    this.agents.push(copy.value);
    return this.duplicateFailure ? err(this.duplicateFailure) : ok(copy.value);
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
    // Comme le serveur : résout le profil (intégré ou personnel), refuse un profil déjà embauché,
    // construit la fiche, puis le domaine valide l'embauche et calcule la politique des capacités.
    const profile = mergeCatalogue(this.customProfiles).find(
      (candidate) => candidate.id === request.profileId,
    );
    if (!profile) {
      return err({
        kind: "rejected",
        code: "unknown_reference",
        message: "Profil introuvable.",
        field: "profileId",
      });
    }
    const present = ensureProfileNotHired(profile.id, this.agents);
    if (!present.ok) return err(refusal(present.error));
    const hired = domainHireAgent(
      { id: `agent-${this.agents.length + 1}`, now: 1 },
      { ...hireDraftOf(profile), profileId: profile.id, model: request.model },
      office,
    );
    if (!hired.ok) return err(refusal(hired.error));
    // Comme le serveur : le nom est rendu unique dans le bureau, d'après ses agents réels.
    const name = uniqueAgentName(
      hired.value.name,
      this.agents.filter((other) => other.officeId === office.id).map((other) => other.name),
    );
    const agent: Agent = { ...hired.value, name };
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

  /** Comme l'API réelle (`PATCH` du modèle) : agent inconnu `not_found`, sinon le modèle est remplacé. */
  async changeAgentModel(
    id: string,
    choice: ModelChoice,
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    if (this.reviseFailure) return err(this.reviseFailure);
    const index = this.agents.findIndex((agent) => agent.id === id);
    const agent = this.agents[index];
    if (!agent) return err(NOT_FOUND_AGENT);
    const changed: Agent = { ...agent, model: modelChoiceToModel(choice) };
    this.agents[index] = changed;
    return ok(changed);
  }

  /** Comme l'API réelle : agent inconnu `not_found`, déjà restreint `agent_already_restricted`. */
  async restrictAgent(
    id: string,
    capabilities: readonly AgentCapability[],
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    const index = this.agents.findIndex((agent) => agent.id === id);
    const agent = this.agents[index];
    if (!agent) return err(NOT_FOUND_AGENT);
    const restricted = applyRestriction(agent, capabilities, 1);
    if (!restricted.ok) return err(refusal(restricted.error));
    this.agents[index] = restricted.value;
    return ok(restricted.value);
  }

  /**
   * Comme l'API réelle : agent inconnu `not_found`, non restreint `agent_not_restricted` (niveaux de
   * capacités seulement : les niveaux de connecteurs (#207) se règlent aussi sur un agent non
   * restreint). Un seul des deux champs suffit ; refus du CEO par le domaine.
   */
  async setAgentPermissions(
    id: string,
    levels: CapabilityLevels | undefined,
    skillLevels?: SkillLevels,
  ): Promise<Result<Agent, OrganisationApiFailure>> {
    this.permissionCalls.push({ id, levels, skillLevels });
    const index = this.agents.findIndex((agent) => agent.id === id);
    const agent = this.agents[index];
    if (!agent) return err(NOT_FOUND_AGENT);
    let updated: Result<Agent, OrganisationError> = ok(agent);
    if (levels !== undefined) updated = applyPermissions(agent, levels, 1);
    if (updated.ok && skillLevels !== undefined) {
      updated = applySkillLevels(updated.value, skillLevels, 1);
    }
    if (!updated.ok) return err(refusal(updated.error));
    this.agents[index] = updated.value;
    return ok(updated.value);
  }

  /** Appels de `setAgentPermissions`, dans l'ordre. */
  readonly permissionCalls: {
    id: string;
    levels: CapabilityLevels | undefined;
    skillLevels: SkillLevels | undefined;
  }[] = [];

  /** Appels de `alwaysAllow` (#207), dans l'ordre, et refus à rendre au prochain appel. */
  readonly alwaysAllowCalls: { id: string; tool: string; skill?: string }[] = [];
  alwaysAllowFailure: OrganisationApiFailure | null = null;

  /** Comme l'API réelle : « Toujours autoriser » applique la règle du domaine (`alwaysAllow`). */
  async alwaysAllow(
    id: string,
    tool: string,
    skill?: string,
  ): Promise<Result<AlwaysAllowed, OrganisationApiFailure>> {
    this.alwaysAllowCalls.push({ id, tool, ...(skill !== undefined && { skill }) });
    if (this.alwaysAllowFailure) return err(this.alwaysAllowFailure);
    const index = this.agents.findIndex((agent) => agent.id === id);
    const agent = this.agents[index];
    if (!agent) return err(NOT_FOUND_AGENT);
    const granted = applyAlwaysAllow(agent, tool, skill === undefined ? undefined : { skill }, 1);
    if (!granted.ok) return err(refusal(granted.error));
    this.agents[index] = granted.value.agent;
    return ok(granted.value);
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

  async listDeliverables(
    filters: DeliverableFilters,
  ): Promise<Result<DeliverablePage, OrganisationApiFailure>> {
    if (this.readFailure) return err(this.readFailure);
    const needle = filters.q?.toLowerCase();
    const matching = [...this.deliverables]
      .filter(
        (d) =>
          (filters.officeId === undefined || d.officeId === filters.officeId) &&
          (filters.agentId === undefined || d.agentId === filters.agentId) &&
          (filters.taskId === undefined || d.taskId === filters.taskId) &&
          (filters.kind === undefined || d.kind === filters.kind) &&
          (!needle ||
            d.title.toLowerCase().includes(needle) ||
            d.path.toLowerCase().includes(needle)),
      )
      .sort((a, b) => b.createdAt - a.createdAt);
    const offset = filters.offset ?? 0;
    const limit = filters.limit ?? 50;
    return ok({
      deliverables: matching.slice(offset, offset + limit),
      nextOffset: matching.length > offset + limit ? offset + limit : null,
    });
  }

  async listTasks(): Promise<Result<TaskList, OrganisationApiFailure>> {
    if (this.readFailure) return err(this.readFailure);
    if (this.taskFailure) return err(this.taskFailure);
    return ok({ tasks: this.tasks.map(toTaskView), truncated: this.tasksTruncated });
  }

  /** Comme l'API réelle : bureau ou agent inconnu `unknown_reference`, sans agent la tâche est au backlog. */
  async createTask(
    request: TaskCreationRequest,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    if (this.taskFailure) return err(this.taskFailure);
    if (!this.offices.some((office) => office.id === request.officeId)) return err(UNKNOWN_OFFICE);
    const agent = request.agentId
      ? (this.agents.find((known) => known.id === request.agentId) ?? null)
      : null;
    if (request.agentId && !agent) {
      return err({
        kind: "rejected",
        code: "unknown_reference",
        message: "Agent introuvable.",
        field: "agentId",
      });
    }
    const group = this.groups.find((known) => known.id === request.groupId) ?? null;
    this.taskCounter += 1;
    const created = buildTask({ id: `task-${this.taskCounter}`, now: 1 }, request, agent, group);
    if (!created.ok) return err(refusal(created.error));
    this.tasks.push(created.value);
    return ok(toTaskView(created.value));
  }

  async updateTask(
    taskId: string,
    changes: Partial<TaskDraft>,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.replaceTask(taskId, (task) => applyTaskChanges(task, changes, 1));
  }

  async assignTask(
    taskId: string,
    agentId: string,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    if (this.taskFailure) return err(this.taskFailure);
    if (!this.tasks.some((task) => task.id === taskId)) return err(NOT_FOUND_TASK);
    const agent = this.agents.find((known) => known.id === agentId);
    if (!agent) {
      return err({
        kind: "rejected",
        code: "unknown_reference",
        message: "Agent introuvable.",
        field: "agentId",
      });
    }
    return this.replaceTask(taskId, (task) => applyTaskAssignment(task, agent, 1));
  }

  async assignTaskToGroup(
    taskId: string,
    groupId: string,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    const group = this.groups.find((known) => known.id === groupId);
    if (!group) {
      return err({
        kind: "rejected",
        code: "unknown_reference",
        message: "Groupe introuvable.",
        field: "groupId",
      });
    }
    return this.replaceTask(taskId, (task) => applyGroupAssignment(task, group, 1));
  }

  async assignTaskFromCeo(
    taskId: string,
    request: CeoAssignmentRequest,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    if (this.taskFailure) return err(this.taskFailure);
    return this.replaceTask(taskId, (task) =>
      delegateCeoTask(task, this.agents, { kind: "assign", ...request }, 1),
    );
  }

  async listCeoTeam(): Promise<Result<readonly CeoTeamMember[], OrganisationApiFailure>> {
    if (this.readFailure) return err(this.readFailure);
    return ok(buildCeoTeam(this.agents, this.offices, this.tasks, 1));
  }

  async unassignTask(taskId: string): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.replaceTask(taskId, (task) => applyTaskAssignment(task, null, 1));
  }

  async changeTaskStatus(
    taskId: string,
    change: TaskStatusChange,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.replaceTask(taskId, (task) => {
      switch (change.action) {
        case "approve":
          return approveTask(task, 1);
        case "rework": {
          const agent = this.agents.find((known) => known.id === task.agentId) ?? null;
          return reworkTask(task, agent, 1, change.feedback);
        }
        case "reset":
          return resetTask(task, 1);
        case "retry":
          return retryTask(task, 1);
      }
    });
  }

  async answerQuestion(
    taskId: string,
    request: QuestionAnswerRequest,
  ): Promise<Result<TaskView, OrganisationApiFailure>> {
    return this.replaceTask(taskId, (task) =>
      answerQuestion(task, { ...request, followsWorkflow: false }, 1),
    );
  }

  async listPendingQuestions(): Promise<
    Result<readonly PendingQuestionItem[], OrganisationApiFailure>
  > {
    if (this.readFailure) return err(this.readFailure);
    return ok(
      this.tasks.flatMap(({ id, title, agentId, pendingQuestion }) =>
        agentId === null || pendingQuestion === null
          ? []
          : [
              {
                taskId: id,
                taskTitle: title,
                agentId,
                agentName: this.agents.find((agent) => agent.id === agentId)?.name ?? "",
                question: pendingQuestion.text,
                askedAt: pendingQuestion.askedAt,
              },
            ],
      ),
    );
  }

  async deleteTask(taskId: string): Promise<Result<void, OrganisationApiFailure>> {
    if (this.taskFailure) return err(this.taskFailure);
    const task = this.tasks.find((known) => known.id === taskId);
    if (!task) return err(NOT_FOUND_TASK);
    const deletable = ensureTaskDeletable(task, 1);
    if (!deletable.ok) return err(refusal(deletable.error));
    this.tasks = this.tasks.filter((known) => known.id !== taskId);
    return ok(undefined);
  }

  /** Applique une règle du domaine à la tâche, ou renvoie son refus ; rien n'est modifié en cas de panne. */
  private replaceTask(
    taskId: string,
    change: (task: Task) => Result<Task, OrganisationError>,
  ): Result<TaskView, OrganisationApiFailure> {
    if (this.taskFailure) return err(this.taskFailure);
    const index = this.tasks.findIndex((task) => task.id === taskId);
    const task = this.tasks[index];
    if (!task) return err(NOT_FOUND_TASK);
    const changed = change(task);
    if (!changed.ok) return err(refusal(changed.error));
    this.tasks[index] = changed.value;
    return ok(toTaskView(changed.value));
  }

  async relayLifecycleEvent(
    event: TaskLifecycleEvent,
  ): Promise<Result<{ readonly outcome: "applied" | "ignored" }, OrganisationApiFailure>> {
    this.relayed.push(event);
    return this.relayFailure ? err(this.relayFailure) : ok({ outcome: this.relayOutcome });
  }

  async claimTasks(
    capacity: number,
    alive?: readonly AliveSession[],
  ): Promise<Result<readonly TaskAssignment[], OrganisationApiFailure>> {
    this.claimRequests.push(capacity);
    this.claimAlive.push(alive);
    if (this.claimFailure) return err(this.claimFailure);
    return ok(this.assignable.splice(0, capacity));
  }

  /** Reprises demandées (#423), et configuration que `resumeTask` servira ; absente : refus. */
  readonly resumeRequests: { taskId: string; capacity: number }[] = [];
  resumption: Result<TaskResumption, OrganisationApiFailure> | null = null;

  async resumeTask(
    taskId: string,
    capacity: number,
  ): Promise<Result<TaskResumption, OrganisationApiFailure>> {
    this.resumeRequests.push({ taskId, capacity });
    return (
      this.resumption ??
      err({
        kind: "rejected",
        code: "task_not_paused",
        message: "Cette tâche n'est plus en pause.",
      })
    );
  }

  async reconcile(
    alive: readonly ReportedSession[],
  ): Promise<Result<{ readonly lost: readonly string[] }, OrganisationApiFailure>> {
    this.reconciled.push(alive);
    return this.reconcileFailure ? err(this.reconcileFailure) : ok({ lost: [...this.lostTaskIds] });
  }
}
