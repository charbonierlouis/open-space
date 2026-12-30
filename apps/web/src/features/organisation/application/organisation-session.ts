import type { AgentCapability, Id, SkillLevels } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { AgentGroup, AgentGroupDraft } from "../domain/agent-group";
import { occupiedSlots, type BreakRoom } from "../domain/break-room";
import { freeSlots, type FloorSlot } from "../domain/floor-slot";
import type { Office, OfficeChanges, OfficeDraft } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import type { Roster } from "../domain/roster";
import type { TaskDraft, TaskView } from "../domain/task";
import type { AgentGroupFailure, AgentGroupsFromBrowser } from "./agent-groups-from-browser";
import type { BreakRoomFailure, BreakRoomFromBrowser } from "./break-room-from-browser";
import type {
  ChangeOfficeFailure,
  ChangeOfficeFromBrowser,
  OfficeGuidelineFailure,
} from "./change-office-from-browser";
import type { CloseOfficeFromBrowser } from "./close-office-from-browser";
import type { DismissAgentFromBrowser } from "./dismiss-agent-from-browser";
import type {
  AgentDuplicationChoices,
  DuplicateAgentFailure,
  DuplicateAgentFromBrowser,
} from "./duplicate-agent-from-browser";
import type { HireFromCatalogue, HireFromCatalogueFailure } from "./hire-from-catalogue";
import type { PendingQuestionItem } from "./list-pending-questions";
import type { LoadOrganisation, OrganisationSnapshot } from "./load-organisation";
import type { OpenOfficeFailure, OpenOfficeFromBrowser } from "./open-office-from-browser";
import type {
  AgentRevisionRequest,
  OrganisationApiFailure,
  QuestionAnswerRequest,
  TaskCreationRequest,
  TaskStatusChange,
} from "./organisation-api";
import type { ChangeAgentModelFromBrowser } from "./change-agent-model-from-browser";
import type { RestrictAgentFromBrowser } from "./restrict-agent-from-browser";
import type { AlwaysAllowFromBrowser } from "./always-allow-from-browser";
import type { AlwaysAllowed } from "./always-allow-tool";
import type { SetAgentPermissionsFromBrowser } from "./set-agent-permissions-from-browser";
import type { CapabilityLevels } from "../domain/tool-policy";
import type { ModelChoice } from "../domain/model-choice";
import type { AgentChangeFailure, ReviseAgentFromBrowser } from "./revise-agent-from-browser";
import type { TaskChangeFailure, TaskCommandsFromBrowser } from "./task-commands-from-browser";

export type OrganisationStatus = "loading" | "ready" | "unavailable";

/** Les tâches se lisent à part : « prêt » (éventuellement tronquées) ou « indisponible ». */
export type TasksStatus = "ready" | "unavailable";

/** État observable de l'Organisation côté navigateur (immuable : un nouvel objet à chaque changement). */
export interface OrganisationState {
  readonly status: OrganisationStatus;
  /** Dans l'ordre de création ; vide tant que `status !== "ready"`. */
  readonly offices: readonly Office[];
  readonly agentsByOffice: Roster;
  /** Salle de pause partagée (#250), `null` sans salle. */
  readonly breakRoom: BreakRoom | null;
  /** Bureau ciblé ; `null` = vue d'ensemble de l'étage. */
  readonly focusedOfficeId: Id | null;
  /** Un recrutement est en cours (ou en file) : la Boutique ne doit pas être fermée avant son résultat. */
  readonly hiring: boolean;
  /** Toutes les tâches, dans l'ordre de création ; vide tant que `status !== "ready"` ou `tasksStatus` indisponible. */
  readonly tasks: readonly TaskView[];
  /**
   * État des seules tâches : leur panne laisse bureaux, agents et scène disponibles (`status` reste
   * « ready ») ; le tableau affiche « Tâches indisponibles » et « Réessayer ».
   */
  readonly tasksStatus: TasksStatus;
  /** La liste est incomplète (plafond de pages atteint) : ce qui est chargé est affiché, et signalé. */
  readonly tasksTruncated: boolean;
  /** Groupes d'agents (#414), dans l'ordre de création ; lus à part, comme les tâches. */
  readonly groups: readonly AgentGroup[];
  readonly groupsStatus: TasksStatus;
}

/**
 * L'API en sait plus que nous : création « indisponible » (a pu aboutir) ou refus d'emplacement
 * (`slot_taken`, `slot_not_adjacent` : un autre onglet a pris ou créé la cellule).
 */
const isStale = (failure: OpenOfficeFailure): boolean =>
  failure.kind === "unavailable" ||
  (failure.kind === "rejected" &&
    (failure.code === "slot_taken" || failure.code === "slot_not_adjacent"));

/** Salle de pause : mêmes cas qu'une ouverture de bureau, ou salle déjà ajoutée dans un autre onglet. */
const isStaleBreakRoom = (failure: BreakRoomFailure): boolean =>
  failure.kind === "unavailable" ||
  (failure.kind === "rejected" &&
    ["break_room_exists", "slot_taken", "slot_not_adjacent"].includes(failure.code));

/**
 * Modification ou fermeture : l'API en sait plus que nous quand elle n'a pas répondu (l'action a pu
 * aboutir), quand le bureau a disparu (`not_found`) ou quand il n'est plus vide (`office_not_empty`).
 */
const isStaleChange = (failure: ChangeOfficeFailure): boolean =>
  failure.kind === "unavailable" ||
  (failure.kind === "rejected" &&
    (failure.code === "not_found" || failure.code === "office_not_empty"));

/** Consigne (#445) : bureau ou consigne disparus, limite atteinte depuis un autre onglet, ou panne. */
const isStaleGuideline = (failure: OfficeGuidelineFailure): boolean =>
  failure.kind === "unavailable" ||
  (failure.kind === "rejected" &&
    (failure.code === "not_found" || failure.code === "guideline_limit_reached"));

/**
 * Modification, déplacement ou renvoi d'un agent : l'API en sait plus que nous quand elle n'a pas
 * répondu (l'action a pu aboutir), quand l'agent ou le bureau cible a disparu (`not_found`,
 * `unknown_reference`), quand le bureau est plein ou l'agent occupé (autre onglet, tâche en cours).
 */
const STALE_AGENT_CODES: readonly string[] = [
  "not_found",
  "unknown_reference",
  "office_full",
  "agent_has_open_tasks",
  "agent_already_restricted",
  "agent_not_restricted",
];
const isStaleAgentChange = (failure: AgentChangeFailure): boolean =>
  failure.kind === "unavailable" ||
  (failure.kind === "rejected" && STALE_AGENT_CODES.includes(failure.code));

/**
 * L'état avec l'agent tel que le serveur le renvoie : remplacé sur place (même rang) dans son bureau,
 * ou retiré de l'ancien et ajouté après les autres du nouveau (déplacement) ; ajouté s'il n'était pas
 * connu. Un bureau cible inconnu le fait seulement disparaître de l'ancien.
 */
function withRevisedAgent(current: OrganisationState, agent: Agent): OrganisationState {
  const entries = Object.entries(current.agentsByOffice).map(([officeId, agents]) => {
    const stays = officeId === agent.officeId && agents.some((other) => other.id === agent.id);
    return [
      officeId,
      stays
        ? agents.map((other) => (other.id === agent.id ? agent : other))
        : agents.filter((other) => other.id !== agent.id),
    ] as const;
  });
  const agentsByOffice = Object.fromEntries(
    entries.map(([officeId, agents]) =>
      officeId === agent.officeId && !agents.some((other) => other.id === agent.id)
        ? [officeId, [...agents, agent]]
        : [officeId, agents],
    ),
  );
  return { ...current, agentsByOffice, groups: withoutMember(current, agent.id, agent.officeId) };
}

/** Les groupes sans cet agent, sauf ceux de `keptOfficeId` (le bureau où il travaille). */
const withoutMember = (
  { groups }: OrganisationState,
  agentId: Id,
  keptOfficeId: Id | null,
): readonly AgentGroup[] =>
  groups.map((group) =>
    group.officeId === keptOfficeId || !group.memberIds.includes(agentId)
      ? group
      : { ...group, memberIds: group.memberIds.filter((id) => id !== agentId) },
  );

/** L'état sans l'agent renvoyé (son poste est libéré). */
function withoutAgent(current: OrganisationState, agentId: Id): OrganisationState {
  return {
    ...current,
    groups: withoutMember(current, agentId, null),
    agentsByOffice: Object.fromEntries(
      Object.entries(current.agentsByOffice).map(([officeId, agents]) => [
        officeId,
        agents.filter((agent) => agent.id !== agentId),
      ]),
    ),
  };
}

/** L'état avec l'agent ajouté à son bureau (après les autres) ; inchangé si le bureau a disparu ou l'agent est déjà là. */
function withAgent(current: OrganisationState, agent: Agent): OrganisationState {
  const officeId = agent.officeId;
  if (officeId === null || !(officeId in current.agentsByOffice)) return current;
  const known = Object.values(current.agentsByOffice).some((agents) =>
    agents.some((other) => other.id === agent.id),
  );
  if (known) return current;
  return {
    ...current,
    agentsByOffice: {
      ...current.agentsByOffice,
      [officeId]: [...(current.agentsByOffice[officeId] ?? []), agent],
    },
  };
}

/**
 * Action sur une tâche : l'API en sait plus que nous quand elle n'a pas répondu (l'action a pu
 * aboutir) ou quand la tâche a changé d'état entre-temps (autre onglet, exécution de l'agent) ou
 * disparu.
 */
const STALE_TASK_CODES: readonly string[] = [
  "not_found",
  "unknown_reference",
  "agent_not_in_office",
  "task_claimed",
  "task_in_progress",
  "task_not_editable",
  "invalid_transition",
  "question_not_pending",
  "task_not_paused",
  "no_free_seat",
];
const isStaleTaskChange = (failure: TaskChangeFailure): boolean =>
  failure.kind === "unavailable" ||
  (failure.kind === "rejected" &&
    // Un groupe refusé (vide) alors qu'il était proposé : ses membres ont changé ailleurs.
    (STALE_TASK_CODES.includes(failure.code) || failure.field === "groupId"));

/** Écriture d'un groupe (#414) : groupe, bureau ou membre disparu ou déplacé, tâches arrivées, ou panne. */
const STALE_GROUP_CODES: readonly string[] = [
  "not_found",
  "unknown_reference",
  "agent_not_in_office",
  "group_name_taken",
  "group_has_open_tasks",
];
const isStaleGroup = (failure: AgentGroupFailure): boolean =>
  failure.kind === "unavailable" ||
  (failure.kind === "rejected" && STALE_GROUP_CODES.includes(failure.code));

/** L'état avec la tâche telle que le serveur la renvoie : remplacée sur place, ou ajoutée à la fin. */
function withTask(current: OrganisationState, task: TaskView): OrganisationState {
  const known = current.tasks.some((other) => other.id === task.id);
  return {
    ...current,
    tasks: known
      ? current.tasks.map((other) => (other.id === task.id ? task : other))
      : [...current.tasks, task],
  };
}

/** L'état avec le groupe tel que le serveur le renvoie : remplacé sur place, ou ajouté à la fin. */
function withGroup(current: OrganisationState, group: AgentGroup): OrganisationState {
  const known = current.groups.some((other) => other.id === group.id);
  return {
    ...current,
    groups: known
      ? current.groups.map((other) => (other.id === group.id ? group : other))
      : [...current.groups, group],
  };
}

/** L'état sans la tâche supprimée. */
function withoutTask(current: OrganisationState, taskId: Id): OrganisationState {
  return { ...current, tasks: current.tasks.filter((task) => task.id !== taskId) };
}

export const INITIAL_ORGANISATION_STATE: OrganisationState = {
  status: "loading",
  offices: [],
  agentsByOffice: {},
  breakRoom: null,
  focusedOfficeId: null,
  hiring: false,
  tasks: [],
  tasksStatus: "ready",
  tasksTruncated: false,
  groups: [],
  groupsStatus: "ready",
};

/** Cellules occupées de l'étage : les bureaux, puis la salle de pause. */
export const selectOccupiedSlots = (state: OrganisationState): FloorSlot[] =>
  occupiedSlots(state.offices, state.breakRoom);

/**
 * Emplacements où ouvrir un bureau, déduits des pièces de l'état (fonction pure du domaine, sans
 * appel réseau, même ordre que l'API). Après un refus `slot_taken`, la source de vérité reste
 * `OrganisationApi.listFreeSlots`.
 */
export function selectFreeSlots(state: OrganisationState): FloorSlot[] {
  return freeSlots(selectOccupiedSlots(state));
}

/** Bureau ciblé, ou `null` en vue d'ensemble. */
export function selectFocusedOffice(state: OrganisationState): Office | null {
  return state.offices.find((office) => office.id === state.focusedOfficeId) ?? null;
}

/** Refus d'une duplication qui montrent que l'état du navigateur est périmé (#444). */
const STALE_DUPLICATION_CODES: readonly string[] = [
  "not_found",
  "unknown_reference",
  "office_full",
  "agent_name_taken",
  "agent_not_restricted",
];

/**
 * Session de l'Organisation côté navigateur : détient l'état (statut, bureaux, agents, bureau ciblé)
 * et orchestre les cas d'usage. `subscribe` / `getState` suivent le contrat d'un store externe
 * (`getState` renvoie la même référence tant que rien ne change).
 */
export class OrganisationSession {
  private state = INITIAL_ORGANISATION_STATE;
  private readonly listeners = new Set<() => void>();
  /** Numéro du dernier chargement démarré : la réponse d'un chargement plus ancien est ignorée. */
  private generation = 0;
  /** Lectures (chargements et relectures) en vol : une écriture réussie pendant l'une d'elles la supplante. */
  private readsInFlight = 0;
  /** File des recrutements : un seul à la fois, pour que noms et postes libres soient à jour. */
  private hiring: Promise<unknown> = Promise.resolve();
  private hiringInFlight = 0;
  /**
   * Bureau à cibler dès qu'il arrive : demandé pendant un chargement (construction réussie, état relancé en
   * lecture), avant que le bureau soit dans l'état. Appliqué par la lecture suivante, puis oublié.
   */
  private pendingFocusId: Id | null = null;

  constructor(
    private readonly loadOrganisation: LoadOrganisation,
    private readonly openOfficeFromBrowser: OpenOfficeFromBrowser,
    private readonly changeOfficeFromBrowser: ChangeOfficeFromBrowser,
    private readonly closeOfficeFromBrowser: CloseOfficeFromBrowser,
    private readonly hireFromCatalogue: HireFromCatalogue,
    private readonly reviseAgentFromBrowser: ReviseAgentFromBrowser,
    private readonly dismissAgentFromBrowser: DismissAgentFromBrowser,
    private readonly taskCommands: TaskCommandsFromBrowser,
    private readonly changeAgentModelFromBrowser: ChangeAgentModelFromBrowser,
    private readonly restrictAgentFromBrowser: RestrictAgentFromBrowser,
    private readonly setAgentPermissionsFromBrowser: SetAgentPermissionsFromBrowser,
    private readonly alwaysAllowFromBrowser: AlwaysAllowFromBrowser,
    private readonly breakRoomFromBrowser: BreakRoomFromBrowser,
    private readonly duplicateAgentFromBrowser: DuplicateAgentFromBrowser,
    private readonly agentGroupsFromBrowser: AgentGroupsFromBrowser,
  ) {}

  getState(): OrganisationState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * (Re)charge les bureaux et les agents. Passe par « chargement » (depuis « prêt », les données
   * précédentes restent visibles) ; un échec donne « indisponible », sans bureau. Un chargement
   * plus récent supplante celui-ci : sa réponse, arrivée trop tard, est ignorée.
   */
  async load(): Promise<void> {
    const generation = ++this.generation;
    this.set({ ...this.state, status: "loading" });
    const loaded = await this.read();
    if (generation !== this.generation) return;
    if (!loaded.ok) {
      this.pendingFocusId = null;
      this.set({ ...INITIAL_ORGANISATION_STATE, status: "unavailable", hiring: this.state.hiring });
      return;
    }
    this.apply(loaded.value, "load");
  }

  /**
   * Relit les données sans repasser par « chargement » (l'interface ne bouge pas) ; en cas d'échec
   * ou si un autre chargement a pris le relais, l'état est laissé tel quel. Public : le travail en
   * direct (tâches relayées par l'ordinateur) y recourt pour refléter ce que le serveur a écrit.
   */
  async refresh(): Promise<void> {
    await this.reconcile();
  }

  private async reconcile(): Promise<void> {
    const generation = ++this.generation;
    const loaded = await this.read();
    if (generation !== this.generation || !loaded.ok) return;
    this.apply(loaded.value, "refresh");
  }

  private async read() {
    this.readsInFlight += 1;
    try {
      return await this.loadOrganisation.execute();
    } finally {
      this.readsInFlight -= 1;
    }
  }

  /**
   * Écriture réussie appliquée à l'état « prêt » (ou chargement relancé si l'état est « chargement »).
   * Une lecture en vol a pu partir avant l'écriture : son instantané, périmé, réécrirait l'ancien
   * état (ancien nom, bureau fermé qui réapparaît, bureau créé qui disparaît). Une relecture lancée
   * après l'écriture la supplante (`generation`) ; sans lecture en vol, l'état suffit.
   */
  private commitWrite(change: (current: OrganisationState) => OrganisationState): void {
    const current = this.getState();
    if (current.status === "loading") {
      void this.load();
    } else if (current.status === "ready") {
      const staleReadInFlight = this.readsInFlight > 0;
      const next = change(current);
      if (next !== current) this.set(next);
      if (staleReadInFlight) void this.reconcile();
    }
  }

  /**
   * Applique un instantané. Une panne des seules tâches : au chargement elles deviennent
   * « indisponibles » ; à une relecture silencieuse (travail en direct), les dernières tâches connues
   * restent affichées, bureaux et agents étant mis à jour.
   */
  private apply(
    { offices, agentsByOffice, breakRoom, tasks, groups }: OrganisationSnapshot,
    origin: "load" | "refresh",
  ): void {
    const pending = this.pendingFocusId;
    this.pendingFocusId = null;
    const target =
      pending !== null && offices.some((office) => office.id === pending)
        ? pending
        : offices.some((office) => office.id === this.state.focusedOfficeId)
          ? this.state.focusedOfficeId
          : null;
    const kept = origin === "refresh" && tasks.status === "unavailable" && this.tasksReady();
    const keptGroups =
      origin === "refresh" &&
      groups.status === "unavailable" &&
      this.state.status === "ready" &&
      this.state.groupsStatus === "ready";
    this.set({
      status: "ready",
      hiring: this.state.hiring,
      groups: keptGroups ? this.state.groups : groups.status === "ready" ? groups.groups : [],
      groupsStatus: keptGroups ? "ready" : groups.status,
      offices,
      agentsByOffice,
      // Lecture en panne : la dernière salle connue reste affichée.
      breakRoom: breakRoom === "unavailable" ? this.state.breakRoom : breakRoom,
      ...(kept
        ? {
            tasks: this.state.tasks,
            tasksStatus: this.state.tasksStatus,
            tasksTruncated: this.state.tasksTruncated,
          }
        : tasks.status === "ready"
          ? { tasks: tasks.tasks, tasksStatus: "ready", tasksTruncated: tasks.truncated }
          : { tasks: [], tasksStatus: "unavailable", tasksTruncated: false }),
      focusedOfficeId: target,
    });
  }

  /**
   * Cible un bureau ; un identifiant inconnu est ignoré, sauf pendant un chargement : le bureau peut
   * arriver avec la lecture en cours, la demande est alors mémorisée (`pendingFocusId`) et appliquée si
   * le bureau est là (oubliée sinon).
   */
  focusOffice(id: Id): void {
    if (!this.state.offices.some((office) => office.id === id)) {
      this.pendingFocusId = this.state.status === "loading" ? id : null;
      return;
    }
    this.pendingFocusId = null;
    if (this.state.focusedOfficeId === id) return;
    this.set({ ...this.state, focusedOfficeId: id });
  }

  /** Revient à la vue d'ensemble. */
  showFloor(): void {
    this.pendingFocusId = null;
    if (this.state.focusedOfficeId === null) return;
    this.set({ ...this.state, focusedOfficeId: null });
  }

  /**
   * Ouvre un bureau ; en cas de succès il rejoint l'état sans rechargement (sans agent, vue
   * inchangée) — seulement si les données sont « prêtes » et qu'il n'y est pas déjà. Créé pendant un
   * chargement, il est récupéré par un nouveau chargement (celui en cours a pu partir avant) ; si
   * les données sont devenues indisponibles, « Réessayer » le fera apparaître. Hors état « prêt »,
   * l'ouverture est refusée sans appel (`not_ready`, distinct d'« indisponible » : rien n'a pu être
   * créé, la liste n'est pas relue). Une création
   * « indisponible » (délai, réponse perdue) a pu aboutir côté serveur : la liste est relue.
   */
  async openOffice(draft: OfficeDraft): Promise<Result<Office, OpenOfficeFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const opened = await this.openOfficeFromBrowser.execute(draft);
    if (!opened.ok) {
      if (isStale(opened.error) && this.getState().status === "ready") {
        await this.reconcile();
      }
      return opened;
    }
    const office = opened.value;
    // Relu : l'état a pu changer pendant l'attente de l'API (le bureau est peut-être déjà là).
    this.commitWrite((current) =>
      current.offices.some((known) => known.id === office.id)
        ? current
        : {
            ...current,
            offices: [...current.offices, office],
            agentsByOffice: { ...current.agentsByOffice, [office.id]: [] },
          },
    );
    return ok(office);
  }

  /**
   * Modifie un bureau (nom, ambiance) ; la version renvoyée par l'API remplace l'ancienne dans
   * l'état sans rechargement. Hors état « prêt » : `not_ready`, sans appel. Un refus qui révèle un
   * état périmé (bureau disparu) ou une panne (la modification a pu passer) relit la liste.
   */
  async updateOffice(
    officeId: Id,
    changes: OfficeChanges,
  ): Promise<Result<Office, ChangeOfficeFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const updated = await this.changeOfficeFromBrowser.execute(officeId, changes);
    if (!updated.ok) {
      if (isStaleChange(updated.error) && this.getState().status === "ready") {
        await this.reconcile();
      }
      return updated;
    }
    this.commitOffice(updated.value);
    return updated;
  }

  /** Ajoute une consigne à un bureau (#445) ; mêmes règles qu'`updateOffice`. */
  addOfficeGuideline(officeId: Id, text: string): Promise<Result<Office, OfficeGuidelineFailure>> {
    return this.writeGuidelines(() => this.changeOfficeFromBrowser.addGuideline(officeId, text));
  }

  reviseOfficeGuideline(
    officeId: Id,
    guidelineId: Id,
    text: string,
  ): Promise<Result<Office, OfficeGuidelineFailure>> {
    return this.writeGuidelines(() =>
      this.changeOfficeFromBrowser.reviseGuideline(officeId, guidelineId, text),
    );
  }

  removeOfficeGuideline(
    officeId: Id,
    guidelineId: Id,
  ): Promise<Result<Office, OfficeGuidelineFailure>> {
    return this.writeGuidelines(() =>
      this.changeOfficeFromBrowser.removeGuideline(officeId, guidelineId),
    );
  }

  private async writeGuidelines(
    write: () => Promise<Result<Office, OfficeGuidelineFailure>>,
  ): Promise<Result<Office, OfficeGuidelineFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const written = await write();
    if (written.ok) this.commitOffice(written.value);
    else if (isStaleGuideline(written.error) && this.getState().status === "ready") {
      await this.reconcile();
    }
    return written;
  }

  /** Le bureau tel que le serveur le renvoie, à sa place. */
  private commitOffice(updated: Office): void {
    this.commitWrite((current) => ({
      ...current,
      offices: current.offices.map((office) => (office.id === updated.id ? updated : office)),
    }));
  }

  /**
   * Ferme un bureau vide : il quitte l'état (et le ciblage, s'il l'était) sans rechargement. Un bureau
   * que l'on sait occupé est refusé sans appel ; un refus du serveur (tâches, agent arrivé depuis un
   * autre onglet, bureau déjà fermé) relit la liste.
   */
  async closeOffice(officeId: Id): Promise<Result<void, ChangeOfficeFailure>> {
    const before = this.state;
    if (before.status !== "ready") return err({ kind: "not_ready" });
    const known = before.agentsByOffice[officeId]?.length ?? 0;
    const closed = await this.closeOfficeFromBrowser.execute(officeId, known);
    if (!closed.ok) {
      if (isStaleChange(closed.error) && this.getState().status === "ready" && known === 0) {
        await this.reconcile();
      }
      return closed;
    }
    this.commitWrite((current) => ({
      ...current,
      offices: current.offices.filter((office) => office.id !== officeId),
      groups: current.groups.filter((group) => group.officeId !== officeId),
      agentsByOffice: Object.fromEntries(
        Object.entries(current.agentsByOffice).filter(([id]) => id !== officeId),
      ),
      focusedOfficeId: current.focusedOfficeId === officeId ? null : current.focusedOfficeId,
    }));
    return closed;
  }

  /** Crée un groupe d'agents dans un bureau (#414) ; mêmes règles qu'`updateOffice`. */
  createAgentGroup(
    officeId: Id,
    draft: AgentGroupDraft,
  ): Promise<Result<AgentGroup, AgentGroupFailure>> {
    return this.writeGroup(
      () => this.agentGroupsFromBrowser.create(officeId, draft),
      (current, group) => withGroup(current, group),
    );
  }

  /** Renomme un groupe et / ou remplace ses membres. */
  updateAgentGroup(
    groupId: Id,
    changes: Partial<AgentGroupDraft>,
  ): Promise<Result<AgentGroup, AgentGroupFailure>> {
    return this.writeGroup(
      () => this.agentGroupsFromBrowser.update(groupId, changes),
      (current, group) => withGroup(current, group),
    );
  }

  /** Supprime un groupe ; les tâches terminées qui le citaient perdent sa mention, comme au serveur. */
  deleteAgentGroup(groupId: Id): Promise<Result<void, AgentGroupFailure>> {
    return this.writeGroup(
      () => this.agentGroupsFromBrowser.remove(groupId),
      (current) => ({
        ...current,
        groups: current.groups.filter((group) => group.id !== groupId),
        tasks: current.tasks.map((task) =>
          task.groupId === groupId ? { ...task, groupId: null } : task,
        ),
      }),
    );
  }

  private async writeGroup<T>(
    write: () => Promise<Result<T, AgentGroupFailure>>,
    change: (current: OrganisationState, written: T) => OrganisationState,
  ): Promise<Result<T, AgentGroupFailure>> {
    if (this.state.status !== "ready" || this.state.groupsStatus !== "ready") {
      return err({ kind: "not_ready" });
    }
    const written = await write();
    if (written.ok) this.commitWrite((current) => change(current, written.value));
    else if (isStaleGroup(written.error) && this.getState().status === "ready") {
      await this.reconcile();
    }
    return written;
  }

  /**
   * Ajoute la salle de pause (#250) : elle rejoint l'état sans rechargement. Hors état « prêt » :
   * `not_ready`, sans appel. Un refus qui révèle un état périmé, ou une panne, relit l'étage.
   */
  async addBreakRoom(slot: FloorSlot): Promise<Result<BreakRoom, BreakRoomFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const added = await this.breakRoomFromBrowser.add(slot);
    if (added.ok) this.commitWrite((current) => ({ ...current, breakRoom: added.value }));
    else await this.reconcileBreakRoom(added.error);
    return added;
  }

  /** Supprime la salle de pause ; mêmes protections que son ajout. */
  async removeBreakRoom(): Promise<Result<void, BreakRoomFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const removed = await this.breakRoomFromBrowser.remove();
    if (removed.ok) this.commitWrite((current) => ({ ...current, breakRoom: null }));
    else await this.reconcileBreakRoom(removed.error);
    return removed;
  }

  private async reconcileBreakRoom(failure: BreakRoomFailure): Promise<void> {
    if (isStaleBreakRoom(failure) && this.getState().status === "ready") await this.reconcile();
  }

  /**
   * Recrute un profil du catalogue dans un bureau ; l'agent rejoint son bureau (après les autres)
   * sans rechargement. Mêmes protections qu'`openOffice` : hors état « prêt », `not_ready` sans
   * appel ; agent déjà présent (récupéré par un chargement) non dupliqué ; agent recruté pendant un
   * chargement récupéré par un nouveau chargement ; bureau disparu entre-temps ignoré. Les
   * recrutements s'exécutent l'un après l'autre (noms et postes libres relus à chaque fois). Un
   * refus `office_full` ou `unknown_reference` de l'API (état périmé) ou un échec « indisponible » (l'agent a pu être
   * recruté) relit la liste en silence.
   */
  hireAgent(
    profileId: string,
    officeId: Id,
    model?: ModelChoice,
  ): Promise<Result<Agent, HireFromCatalogueFailure>> {
    return this.enqueueHire(() => this.performHire(profileId, officeId, model));
  }

  /**
   * Duplique un agent dans un bureau (#444). Même file, même drapeau `hiring` et mêmes protections que
   * `hireAgent`. Un refus qui révèle un état périmé (source renvoyée, nom pris, bureau plein ou
   * disparu) ou un échec « indisponible » (la copie a pu être créée) relit la liste en silence.
   */
  duplicateAgent(
    sourceId: Id,
    choices: AgentDuplicationChoices,
  ): Promise<Result<Agent, DuplicateAgentFailure>> {
    return this.enqueueHire(() => this.performDuplication(sourceId, choices));
  }

  /** File des créations d'agents (recrutements et duplications), une à la fois. */
  private enqueueHire<T>(start: () => Promise<T>): Promise<T> {
    // Démarre tout de suite quand rien n'est en cours ; sinon attend la fin du précédent.
    const run = this.hiringInFlight === 0 ? start() : this.hiring.then(start);
    this.hiringInFlight += 1;
    this.setHiring(true);
    // Le drapeau retombe avant que l'appelant ne reçoive le résultat.
    const tracked = run.finally(() => {
      this.hiringInFlight -= 1;
      if (this.hiringInFlight === 0) this.setHiring(false);
    });
    this.hiring = tracked.catch(() => undefined);
    return tracked;
  }

  /**
   * Modifie un agent (fiche) et, au besoin, le déplace : un seul appel. La version renvoyée par l'API
   * remplace l'ancienne dans l'état sans rechargement. Hors état « prêt » : `not_ready`, sans appel.
   * Un refus qui révèle un état périmé (agent renvoyé ailleurs, bureau plein ou disparu, agent occupé)
   * ou une panne (la modification a pu passer) relit la liste en silence. Une écriture réussie passe par
   * `commitWrite` : une lecture partie avant ne ramène pas l'ancienne fiche.
   */
  async updateAgent(
    agentId: Id,
    revision: AgentRevisionRequest,
  ): Promise<Result<Agent, AgentChangeFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const revised = await this.reviseAgentFromBrowser.execute(agentId, revision);
    if (!revised.ok) {
      if (isStaleAgentChange(revised.error) && this.getState().status === "ready") {
        await this.reconcile();
      }
      return revised;
    }
    const agent = revised.value;
    this.commitWrite((current) => withRevisedAgent(current, agent));
    return revised;
  }

  /**
   * Change le modèle Claude d'un agent embauché (#125) ; il prend effet à la prochaine tâche. La version
   * renvoyée par l'API remplace l'ancienne sans rechargement. Hors état « prêt » : `not_ready`, sans appel.
   * Un refus qui révèle un état périmé (agent disparu) ou une panne (le changement a pu passer) relit la
   * liste en silence ; `ceo_locked` ne change rien à l'état.
   */
  async changeAgentModel(
    agentId: Id,
    choice: ModelChoice,
  ): Promise<Result<Agent, AgentChangeFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const changed = await this.changeAgentModelFromBrowser.execute(agentId, choice);
    if (!changed.ok) {
      if (isStaleAgentChange(changed.error) && this.getState().status === "ready") {
        await this.reconcile();
      }
      return changed;
    }
    const agent = changed.value;
    this.commitWrite((current) => withRevisedAgent(current, agent));
    return changed;
  }

  /**
   * Restreint un agent embauché avant les permissions (#185) à des capacités choisies ; effet à sa
   * prochaine tâche. L'agent renvoyé par l'API remplace l'ancien sans rechargement. Hors état « prêt » :
   * `not_ready`, sans appel. Un refus qui révèle un état périmé (agent disparu, déjà restreint dans un
   * autre onglet) ou une panne relit la liste en silence ; `ceo_locked` et `invalid` ne changent rien.
   */
  async restrictAgent(
    agentId: Id,
    capabilities: readonly AgentCapability[],
  ): Promise<Result<Agent, AgentChangeFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const restricted = await this.restrictAgentFromBrowser.execute(agentId, capabilities);
    if (!restricted.ok) {
      if (isStaleAgentChange(restricted.error) && this.getState().status === "ready") {
        await this.reconcile();
      }
      return restricted;
    }
    const agent = restricted.value;
    this.commitWrite((current) => withRevisedAgent(current, agent));
    return restricted;
  }

  /**
   * Règle les droits d'un agent restreint (un niveau par capacité) ; effet à sa prochaine tâche. L'agent
   * renvoyé par l'API remplace l'ancien sans rechargement. Hors état « prêt » : `not_ready`, sans appel.
   * Un refus qui révèle un état périmé (agent disparu, plus restreint) ou une panne relit la liste.
   */
  async setAgentPermissions(
    agentId: Id,
    levels: CapabilityLevels | undefined,
    skillLevels?: SkillLevels,
  ): Promise<Result<Agent, AgentChangeFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const updated = await this.setAgentPermissionsFromBrowser.execute(agentId, levels, skillLevels);
    if (!updated.ok) {
      if (isStaleAgentChange(updated.error) && this.getState().status === "ready") {
        await this.reconcile();
      }
      return updated;
    }
    const agent = updated.value;
    this.commitWrite((current) => withRevisedAgent(current, agent));
    return updated;
  }

  /**
   * « Toujours autoriser » (#207) : passe en « Automatique » le droit (capacité ou connecteur) d'un
   * outil demandé ; l'agent renvoyé par l'API remplace l'ancien sans rechargement. Hors état
   * « prêt » : `not_ready`, sans appel. Un refus ou une panne n'écrit rien ; un refus qui révèle un
   * état périmé relit la liste.
   */
  async alwaysAllow(
    agentId: Id,
    tool: string,
    skill?: string,
  ): Promise<Result<AlwaysAllowed, AgentChangeFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const granted = await this.alwaysAllowFromBrowser.execute(agentId, tool, skill);
    if (!granted.ok) {
      if (isStaleAgentChange(granted.error) && this.getState().status === "ready") {
        await this.reconcile();
      }
      return granted;
    }
    const agent = granted.value.agent;
    this.commitWrite((current) => withRevisedAgent(current, agent));
    return granted;
  }

  /**
   * Renvoie un agent : il quitte l'état (son poste est libéré) sans rechargement. Même protection
   * contre les courses (`commitWrite` : une relecture périmée ne le fait pas réapparaître). Un refus du
   * serveur (tâche en cours, agent déjà renvoyé ailleurs) ou une panne relit la liste en silence.
   */
  async dismissAgent(agentId: Id): Promise<Result<void, AgentChangeFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const dismissed = await this.dismissAgentFromBrowser.execute(agentId);
    if (!dismissed.ok) {
      if (isStaleAgentChange(dismissed.error) && this.getState().status === "ready") {
        await this.reconcile();
      }
      return dismissed;
    }
    this.commitWrite((current) => withoutAgent(current, agentId));
    return dismissed;
  }

  /**
   * Crée une tâche (Backlog sans agent, À faire avec un agent). Hors état « prêt » : `not_ready`, sans
   * appel. Une écriture réussie passe par `commitWrite` : une relecture partie avant ne la fait pas
   * disparaître.
   */
  createTask(request: TaskCreationRequest): Promise<Result<TaskView, TaskChangeFailure>> {
    return this.writeTask(() => this.taskCommands.create(request));
  }

  /** Modifie le titre et/ou la description (Backlog ou À faire). */
  updateTask(
    taskId: Id,
    changes: Partial<TaskDraft>,
  ): Promise<Result<TaskView, TaskChangeFailure>> {
    return this.writeTask(() => this.taskCommands.update(taskId, changes));
  }

  /** Confie la tâche à un agent de son bureau (Backlog → À faire). */
  assignTask(taskId: Id, agentId: Id): Promise<Result<TaskView, TaskChangeFailure>> {
    return this.writeTask(() => this.taskCommands.assign(taskId, agentId));
  }

  /** Confie la tâche à un groupe de son bureau (#416) : le premier membre libre la prendra. */
  assignTaskToGroup(taskId: Id, groupId: Id): Promise<Result<TaskView, TaskChangeFailure>> {
    return this.writeTask(() => this.taskCommands.assignToGroup(taskId, groupId));
  }

  /** Retire l'agent d'une tâche à faire : elle retourne dans le Backlog. */
  unassignTask(taskId: Id): Promise<Result<TaskView, TaskChangeFailure>> {
    return this.writeTask(() => this.taskCommands.unassign(taskId));
  }

  /** Valide, redemande, remet à faire ou relance ; une transition interdite est refusée avec le message de l'API. */
  changeTaskStatus(
    taskId: Id,
    change: TaskStatusChange,
  ): Promise<Result<TaskView, TaskChangeFailure>> {
    return this.writeTask(() => this.taskCommands.changeStatus(taskId, change));
  }

  /** Répond à la question d'un agent (#260) : la tâche répondue remplace l'ancienne dans l'état. */
  answerQuestion(
    taskId: Id,
    request: QuestionAnswerRequest,
  ): Promise<Result<TaskView, TaskChangeFailure>> {
    return this.writeTask(() => this.taskCommands.answer(taskId, request));
  }

  /** Questions en attente de l'entreprise (#262), lues au serveur : rien n'est gardé dans l'état. */
  listPendingQuestions(): Promise<Result<readonly PendingQuestionItem[], OrganisationApiFailure>> {
    return this.taskCommands.pendingQuestions();
  }

  /** Supprime une tâche (pas en cours) : elle quitte l'état sans rechargement. */
  async deleteTask(taskId: Id): Promise<Result<void, TaskChangeFailure>> {
    if (!this.tasksReady()) return err({ kind: "not_ready" });
    const removed = await this.taskCommands.remove(taskId);
    if (!removed.ok) {
      await this.reconcileAfterRefusal(removed.error);
      return removed;
    }
    this.commitWrite((current) => withoutTask(current, taskId));
    return removed;
  }

  /** Écriture d'une tâche : refus hors état « prêt », relecture si l'état est périmé, sinon `commitWrite`. */
  private async writeTask(
    run: () => Promise<Result<TaskView, TaskChangeFailure>>,
  ): Promise<Result<TaskView, TaskChangeFailure>> {
    if (!this.tasksReady()) return err({ kind: "not_ready" });
    const written = await run();
    if (!written.ok) {
      await this.reconcileAfterRefusal(written.error);
      return written;
    }
    const task = written.value;
    this.commitWrite((current) => withTask(current, task));
    return written;
  }

  /** Les tâches sont lisibles : l'écriture d'une tâche est possible (sinon `not_ready`, sans appel). */
  private tasksReady(): boolean {
    return this.state.status === "ready" && this.state.tasksStatus === "ready";
  }

  private async reconcileAfterRefusal(failure: TaskChangeFailure): Promise<void> {
    if (isStaleTaskChange(failure) && this.getState().status === "ready") await this.reconcile();
  }

  private setHiring(hiring: boolean): void {
    if (this.state.hiring !== hiring) this.set({ ...this.state, hiring });
  }

  private async performHire(
    profileId: string,
    officeId: Id,
    model: ModelChoice | undefined,
  ): Promise<Result<Agent, HireFromCatalogueFailure>> {
    const before = this.getState();
    if (before.status !== "ready") return err({ kind: "not_ready" });
    const office = before.offices.find((known) => known.id === officeId);
    if (!office) {
      return err({
        kind: "rejected",
        code: "unknown_reference",
        message: "Bureau introuvable.",
        field: "officeId",
      });
    }
    const colleagues = before.agentsByOffice[office.id] ?? [];
    const hired = await this.hireFromCatalogue.execute({
      profileId,
      office,
      agents: colleagues,
      ...(model === undefined ? {} : { model }),
    });
    if (!hired.ok) {
      const { error } = hired;
      // Relu quand l'API en sait plus que nous : « indisponible » (l'agent a pu être recruté),
      // `office_full` (décidé ici sur un état périmé, ou par l'API), ou `unknown_reference`
      // (bureau supprimé côté serveur) ou `profile_already_hired` (embauché depuis un autre onglet) : état périmé.
      const stale =
        error.kind === "unavailable" ||
        (error.kind === "rejected" &&
          (error.code === "unknown_reference" ||
            error.code === "office_full" ||
            error.code === "profile_already_hired"));
      if (stale && this.getState().status === "ready") await this.reconcile();
      return hired;
    }
    const agent = hired.value;
    this.commitWrite((current) => withAgent(current, agent));
    return hired;
  }

  private async performDuplication(
    sourceId: Id,
    choices: AgentDuplicationChoices,
  ): Promise<Result<Agent, DuplicateAgentFailure>> {
    const before = this.getState();
    if (before.status !== "ready") return err({ kind: "not_ready" });
    const office = before.offices.find((known) => known.id === choices.officeId);
    if (!office) {
      return err({
        kind: "rejected",
        code: "unknown_reference",
        message: "Bureau introuvable.",
        field: "officeId",
      });
    }
    const copied = await this.duplicateAgentFromBrowser.execute({
      sourceId,
      office,
      agents: before.agentsByOffice[office.id] ?? [],
      choices,
    });
    if (!copied.ok) {
      const { error } = copied;
      const stale =
        error.kind === "unavailable" ||
        (error.kind === "rejected" &&
          (STALE_DUPLICATION_CODES.includes(error.code) ||
            // Un outil choisi n'est plus offert par le bureau (#444).
            (error.code === "invalid" && error.field === "toolIds")));
      if (stale && this.getState().status === "ready") await this.reconcile();
      return copied;
    }
    const agent = copied.value;
    this.commitWrite((current) => withAgent(current, agent));
    return copied;
  }

  private set(next: OrganisationState): void {
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }
}
