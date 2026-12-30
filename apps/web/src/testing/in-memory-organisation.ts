import type {
  AgentConversation,
  AgentMessage,
} from "../features/organisation/domain/agent-conversation";
import type { Id } from "@open-space/shared/domain";
import type { ActivityEntry } from "@/features/organisation/domain/activity";
import type {
  Conversation,
  ConversationMessage,
} from "@/features/organisation/domain/conversation";
import type { TaskDeliverable } from "@/features/organisation/domain/deliverable";
import type { CustomProfile } from "@/features/organisation/domain/custom-profile";
import type { Workflow } from "@/features/organisation/domain/workflow";
import { isRunActive, type WorkflowRun } from "@/features/organisation/domain/workflow-run";
import type { Agent } from "@/features/organisation/domain/agent";
import { normalizeGroupName, type AgentGroup } from "@/features/organisation/domain/agent-group";
import { DEFAULT_AGENT_LIMIT } from "@/features/organisation/domain/agent-limit";
import type { BreakRoom } from "@/features/organisation/domain/break-room";
import type { Office } from "@/features/organisation/domain/office";
import type { Routine, RoutineSkip } from "@/features/organisation/domain/routine";
import type { Task } from "@/features/organisation/domain/task";
import type { ToolRef } from "@/features/organisation/domain/tool";
import {
  CeoOfficeExistsError,
  SlotTakenError,
  type ActivityLogRepository,
  type AgentGroupRepository,
  type AgentRepository,
  type BreakRoomRepository,
  type CompanyToolRepository,
  type ConversationMessageRepository,
  type ConversationRepository,
  type AgentConversationRepository,
  type CustomProfileRepository,
  type DeliverableRepository,
  type WorkflowRepository,
  type WorkflowRunRepository,
  type OfficeRepository,
  type RoutineRepository,
  type OrganisationStore,
  type OrganisationTransaction,
  type OrganisationUnitOfWork,
  type TaskRepository,
} from "@/features/organisation/application/ports";

interface State {
  offices: Map<Id, Office>;
  breakRoom: BreakRoom | null;
  agents: Map<Id, Agent>;
  agentGroups: Map<Id, AgentGroup>;
  customProfiles: Map<Id, CustomProfile>;
  workflows: Map<Id, Workflow>;
  workflowRuns: Map<Id, WorkflowRun>;
  routines: Map<Id, Routine>;
  routineSkips: (RoutineSkip & { routineId: Id })[];
  tasks: Map<Id, Task>;
  tools: Map<string, ToolRef>;
  activity: ActivityEntry[];
  deliverables: TaskDeliverable[];
  conversations: Map<Id, Conversation>;
  conversationMessages: Map<Id, ConversationMessage>;
  agentConversations: Map<Id, AgentConversation>;
  agentMessages: Map<Id, AgentMessage>;
}

/** Écriture en attente, rejouée sur l'état validé à la fin de la transaction. */
type Write = (state: State) => void;

const byCreation = <T extends { createdAt: number }>(items: Iterable<T>): T[] =>
  [...items].sort((a, b) => a.createdAt - b.createdAt);

const byId = (tools: Iterable<ToolRef>): ToolRef[] =>
  [...tools].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function latestSkips(state: State, routineId: Id, limit: number): RoutineSkip[] {
  return state.routineSkips
    .filter((skip) => skip.routineId === routineId)
    .sort((a, b) => b.dueAt - a.dueAt)
    .slice(0, limit)
    .map(({ dueAt, reason, missedCount }) => ({ dueAt, reason, missedCount }));
}

/** Retire l'agent de tous ses groupes. */
function leaveGroups(state: State, agentId: Id): void {
  for (const group of state.agentGroups.values()) {
    const memberIds = group.memberIds.filter((id) => id !== agentId);
    state.agentGroups.set(group.id, { ...group, memberIds });
  }
}

/** La conversation et ses messages. */
function dropAgentConversation(state: State, id: Id): void {
  state.agentConversations.delete(id);
  for (const message of state.agentMessages.values()) {
    if (message.conversationId === id) state.agentMessages.delete(message.id);
  }
}

const emptyState = (): State => ({
  offices: new Map(),
  breakRoom: null,
  agents: new Map(),
  agentGroups: new Map(),
  customProfiles: new Map(),
  workflows: new Map(),
  workflowRuns: new Map(),
  routines: new Map(),
  routineSkips: [],
  tasks: new Map(),
  tools: new Map(),
  activity: [],
  deliverables: [],
  conversations: new Map(),
  conversationMessages: new Map(),
  agentConversations: new Map(),
  agentMessages: new Map(),
});

/** Entreprise utilisée quand un test n'en précise aucune (une seule entreprise). */
export const DEFAULT_TEST_COMPANY_ID = "company-test";

/**
 * Faux en mémoire du stockage Organisation, cloisonné par entreprise : chaque entreprise a son
 * propre état et ses propres verrous (comme `company_id` et les verrous par entreprise en base).
 */
export class InMemoryOrganisationStore implements OrganisationStore {
  private readonly committed = new Map<Id, State>();
  private readonly lockTails = new Map<string, Promise<void>>();
  private readonly agentLimits = new Map<Id, number>();

  forCompany(companyId: Id): InMemoryOrganisationUnitOfWork {
    return new InMemoryOrganisationUnitOfWork(this, companyId);
  }

  /** État validé d'une entreprise (assertions de tests). */
  state(companyId: Id): State {
    let state = this.committed.get(companyId);
    if (!state) {
      state = emptyState();
      this.committed.set(companyId, state);
    }
    return state;
  }

  /** Limite d'agents enregistrée d'une entreprise (colonne de `companies` en base). */
  agentLimit(companyId: Id): number {
    return this.agentLimits.get(companyId) ?? DEFAULT_AGENT_LIMIT;
  }

  setAgentLimit(companyId: Id, limit: number): void {
    this.agentLimits.set(companyId, limit);
  }

  /** Session de transaction sur une entreprise, validée par l'appelant (`commit`) puis libérée (`release`). */
  begin(companyId: Id) {
    return new Session(
      () => this.state(companyId),
      (next) => this.replace(companyId, next),
      (key) => this.acquire(`${companyId}/${key}`),
      () => this.agentLimit(companyId),
    );
  }

  replace(companyId: Id, next: State): void {
    this.committed.set(companyId, next);
  }

  /** Verrou exclusif sur une clé ; renvoie sa libération. */
  async acquire(key: string): Promise<() => void> {
    const previous = this.lockTails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.lockTails.set(
      key,
      previous.then(() => mine),
    );
    await previous;
    return release;
  }
}

/**
 * Faux en mémoire de l'unité de travail Organisation d'UNE entreprise. Il imite Postgres en
 * `READ COMMITTED` : lectures sur l'état validé + écritures de la transaction, verrous par ligne
 * (`getForUpdate`) tenus jusqu'à la fin, clés étrangères (RESTRICT, SET NULL) ; une erreur annule
 * tout. Sans argument : un stockage neuf et l'entreprise `DEFAULT_TEST_COMPANY_ID`.
 */
export class InMemoryOrganisationUnitOfWork implements OrganisationUnitOfWork {
  constructor(
    private readonly store: InMemoryOrganisationStore = new InMemoryOrganisationStore(),
    private readonly companyId: Id = DEFAULT_TEST_COMPANY_ID,
  ) {}

  async run<T>(work: (tx: OrganisationTransaction) => Promise<T>): Promise<T> {
    // Clés de verrou préfixées par l'entreprise : deux entreprises ne se bloquent jamais.
    const session = this.store.begin(this.companyId);
    try {
      const value = await work(session.transaction);
      session.commit();
      return value;
    } finally {
      session.release();
    }
  }

  /** Règle la limite d'agents de l'entreprise (hors cas d'usage). */
  setAgentLimit(limit: number): void {
    this.store.setAgentLimit(this.companyId, limit);
  }

  /** État validé de l'entreprise (assertions de tests). */
  snapshot(): {
    offices: Office[];
    agents: Agent[];
    agentGroups: AgentGroup[];
    customProfiles: CustomProfile[];
    workflows: Workflow[];
    workflowRuns: WorkflowRun[];
    routines: Routine[];
    routineSkips: (RoutineSkip & { routineId: Id })[];
    tasks: Task[];
    tools: ToolRef[];
    activity: ActivityEntry[];
    deliverables: TaskDeliverable[];
    conversations: Conversation[];
    conversationMessages: ConversationMessage[];
  } {
    const committed = this.store.state(this.companyId);
    return {
      offices: [...committed.offices.values()],
      agents: [...committed.agents.values()],
      agentGroups: byCreation(committed.agentGroups.values()),
      customProfiles: [...committed.customProfiles.values()],
      workflows: byCreation(committed.workflows.values()),
      workflowRuns: byCreation(committed.workflowRuns.values()),
      routines: byCreation(committed.routines.values()),
      routineSkips: [...committed.routineSkips],
      tasks: [...committed.tasks.values()],
      tools: byId(committed.tools.values()),
      activity: [...committed.activity],
      deliverables: [...committed.deliverables],
      conversations: byCreation(committed.conversations.values()),
      conversationMessages: [...committed.conversationMessages.values()].sort(
        (a, b) => a.createdAt - b.createdAt || a.seq - b.seq,
      ),
    };
  }
}

class Session {
  readonly transaction: OrganisationTransaction;
  private readonly writes: Write[] = [];
  private readonly held = new Map<string, () => void>();

  constructor(
    private readonly committed: () => State,
    private readonly replace: (next: State) => void,
    private readonly acquire: (key: string) => Promise<() => void>,
    private readonly agentLimit: () => number,
  ) {
    this.transaction = {
      offices: this.officeRepository(),
      breakRooms: this.breakRoomRepository(),
      agents: this.agentRepository(),
      agentGroups: this.agentGroupRepository(),
      customProfiles: this.customProfileRepository(),
      workflows: this.workflowRepository(),
      workflowRuns: this.workflowRunRepository(),
      routines: this.routineRepository(),
      tasks: this.taskRepository(),
      activity: this.activityRepository(),
      tools: this.toolRepository(),
      deliverables: this.deliverableRepository(),
      conversations: this.conversationRepository(),
      conversationMessages: this.conversationMessageRepository(),
      agentConversations: this.agentConversationRepository(),
      agentLimit: { get: async () => this.agentLimit() },
    };
  }

  /** Ce que voit la transaction : l'état validé du moment, plus ses propres écritures. */
  private view(): State {
    const state = structuredClone(this.committed());
    for (const write of this.writes) write(state);
    return state;
  }

  /** Valide l'écriture (clés étrangères…) sur la vue courante avant de la mémoriser. */
  private write(write: Write): void {
    write(this.view());
    this.writes.push(write);
  }

  commit(): void {
    const next = structuredClone(this.committed());
    for (const write of this.writes) write(next);
    this.replace(next);
  }

  release(): void {
    for (const release of this.held.values()) release();
    this.held.clear();
  }

  private async lock(table: string, id: Id): Promise<void> {
    const key = `${table}:${id}`;
    if (!this.held.has(key)) this.held.set(key, await this.acquire(key));
  }

  private officeRepository(): OfficeRepository {
    return {
      get: async (id) => this.view().offices.get(id) ?? null,
      getForUpdate: async (id) => {
        await this.lock("office", id);
        return this.view().offices.get(id) ?? null;
      },
      lockCreation: () => this.lock("office-creation", "*"),
      list: async () => byCreation(this.view().offices.values()),
      count: async () => this.view().offices.size,
      save: async (office) =>
        this.write((s) => {
          // Comme la contrainte UNIQUE (slot_x, slot_y) de la base.
          const clash = [...s.offices.values()].some(
            (other) =>
              other.id !== office.id &&
              other.slot.x === office.slot.x &&
              other.slot.y === office.slot.y,
          );
          if (clash) throw new SlotTakenError();
          // Comme l'index partiel `offices_single_ceo`.
          const secondCeo =
            office.kind === "ceo" &&
            [...s.offices.values()].some((other) => other.id !== office.id && other.kind === "ceo");
          if (secondCeo) throw new CeoOfficeExistsError();
          s.offices.set(office.id, office);
        }),
      delete: async (id) =>
        this.write((s) => {
          const used =
            [...s.agents.values()].some((a) => a.officeId === id) ||
            [...s.tasks.values()].some((t) => t.officeId === id) ||
            s.deliverables.some((d) => d.officeId === id);
          const hosted = [...s.routines.values()].some((routine) => routine.officeId === id);
          if (used || hosted) {
            throw new Error("Clé étrangère : le bureau est encore référencé (RESTRICT).");
          }
          s.offices.delete(id);
          for (const group of [...s.agentGroups.values()]) {
            if (group.officeId === id) s.agentGroups.delete(group.id);
          }
        }),
    };
  }

  private breakRoomRepository(): BreakRoomRepository {
    return {
      get: async () => this.view().breakRoom,
      save: async (room) =>
        this.write((s) => {
          // Comme la clé primaire `company_id` de la base.
          if (s.breakRoom) throw new Error("Clé primaire : une salle de pause existe déjà.");
          s.breakRoom = room;
        }),
      delete: async () => this.write((s) => void (s.breakRoom = null)),
    };
  }

  private agentRepository(): AgentRepository {
    return {
      get: async (id) => this.view().agents.get(id) ?? null,
      getForUpdate: async (id) => {
        await this.lock("agent", id);
        return this.view().agents.get(id) ?? null;
      },
      lockNames: () => this.lock("agent-names", "*"),
      list: async (filter) =>
        byCreation(this.view().agents.values()).filter(
          (a) => filter?.officeId === undefined || a.officeId === filter.officeId,
        ),
      countByOffice: async (officeId) =>
        [...this.view().agents.values()].filter((a) => a.officeId === officeId).length,
      save: async (agent) =>
        this.write((s) => {
          if (agent.officeId !== null && !s.offices.has(agent.officeId)) {
            throw new Error("Clé étrangère : bureau inexistant.");
          }
          // Comme l'index partiel `agents_single_ceo`.
          const secondCeo =
            agent.kind === "ceo" &&
            [...s.agents.values()].some((other) => other.id !== agent.id && other.kind === "ceo");
          if (secondCeo) throw new Error("Contrainte d'unicité : un seul agent CEO.");
          s.agents.set(agent.id, agent);
        }),
      delete: async (id) =>
        this.write((s) => {
          const assigned = [...s.routines.values()].some(
            (routine) => routine.assignee.kind === "agent" && routine.assignee.agentId === id,
          );
          if (assigned) throw new Error("Clé étrangère : l'agent est encore assigné (RESTRICT).");
          s.agents.delete(id);
          // Comme `ON DELETE CASCADE` depuis l'agent.
          for (const conversation of s.agentConversations.values()) {
            if (conversation.agentId === id) dropAgentConversation(s, conversation.id);
          }
          leaveGroups(s, id);
          for (const task of s.tasks.values()) {
            if (task.agentId === id) s.tasks.set(task.id, { ...task, agentId: null });
          }
          s.deliverables = s.deliverables.map((d) =>
            d.agentId === id ? { ...d, agentId: null } : d,
          );
        }),
    };
  }

  private agentGroupRepository(): AgentGroupRepository {
    return {
      get: async (id) => this.view().agentGroups.get(id) ?? null,
      listByOffice: async (officeId) =>
        byCreation(this.view().agentGroups.values()).filter((g) => g.officeId === officeId),
      save: async (group) =>
        this.write((s) => {
          if (!s.offices.has(group.officeId) || group.memberIds.some((id) => !s.agents.has(id))) {
            throw new Error("Clé étrangère : bureau ou membre inexistant.");
          }
          const taken = [...s.agentGroups.values()].some(
            (other) =>
              other.id !== group.id &&
              other.officeId === group.officeId &&
              normalizeGroupName(other.name) === normalizeGroupName(group.name),
          );
          if (taken) throw new Error("Contrainte d'unicité : nom de groupe déjà pris.");
          s.agentGroups.set(group.id, group);
        }),
      removeAgent: async (agentId) => this.write((s) => leaveGroups(s, agentId)),
      list: async () => byCreation(this.view().agentGroups.values()),
      delete: async (id) =>
        this.write((s) => {
          if ([...s.tasks.values()].some((task) => task.groupId === id)) {
            throw new Error("Clé étrangère : le groupe a encore des tâches.");
          }
          s.agentGroups.delete(id);
        }),
    };
  }

  private customProfileRepository(): CustomProfileRepository {
    return {
      list: async () => byCreation(this.view().customProfiles.values()),
      save: async (profile) => this.write((s) => void s.customProfiles.set(profile.id, profile)),
    };
  }

  private workflowRepository(): WorkflowRepository {
    return {
      get: async (id) => this.view().workflows.get(id) ?? null,
      getForUpdate: async (id) => {
        await this.lock("workflow", id);
        return this.view().workflows.get(id) ?? null;
      },
      list: async () => byCreation(this.view().workflows.values()),
      findByAgentRequest: async (requestId) =>
        [...this.view().workflows.values()].find(
          (w) => w.createdByAgent?.requestId === requestId,
        ) ?? null,
      countCreatedFromSource: async (sourceTaskId) =>
        [...this.view().workflows.values()].filter(
          (w) => w.createdByAgent?.sourceTaskId === sourceTaskId,
        ).length,
      save: async (workflow) =>
        this.write((s) => {
          if (workflow.createdByAgent) {
            // Comme l'index unique `workflows_created_by_agent_request_unique` : une demande, un workflow.
            const { requestId } = workflow.createdByAgent;
            const duplicate = [...s.workflows.values()].some(
              (other) => other.id !== workflow.id && other.createdByAgent?.requestId === requestId,
            );
            if (duplicate) throw new Error("Contrainte d'unicité : une demande, un workflow.");
          }
          s.workflows.set(workflow.id, workflow);
        }),
      delete: async (id) => this.write((s) => void s.workflows.delete(id)),
    };
  }

  private workflowRunRepository(): WorkflowRunRepository {
    const mostRecent = (runs: Iterable<WorkflowRun>) =>
      [...runs].sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))[0] ?? null;
    return {
      get: async (id) => this.view().workflowRuns.get(id) ?? null,
      getActiveByTask: async (taskId) =>
        [...this.view().workflowRuns.values()].find(
          (run) => run.taskId === taskId && isRunActive(run),
        ) ?? null,
      latestByTask: async (taskId) =>
        mostRecent([...this.view().workflowRuns.values()].filter((run) => run.taskId === taskId)),
      listLatestByTasks: async (taskIds) =>
        [...new Set(taskIds)].flatMap(
          (taskId) =>
            mostRecent(
              [...this.view().workflowRuns.values()].filter((run) => run.taskId === taskId),
            ) ?? [],
        ),
      listActive: async () => byCreation(this.view().workflowRuns.values()).filter(isRunActive),
      findByAgentRequest: async (requestId) =>
        [...this.view().workflowRuns.values()].find(
          (run) => run.startedByAgent?.requestId === requestId,
        ) ?? null,
      countStartedFromSource: async (sourceTaskId) =>
        [...this.view().workflowRuns.values()].filter(
          (run) => run.startedByAgent?.sourceTaskId === sourceTaskId,
        ).length,
      save: async (run) =>
        this.write((s) => {
          if (!s.tasks.has(run.taskId)) throw new Error("Clé étrangère : tâche inexistante.");
          if (run.startedByAgent) {
            // Comme l'index unique `workflow_runs_started_by_agent_request_unique`.
            const { requestId } = run.startedByAgent;
            const duplicate = [...s.workflowRuns.values()].some(
              (other) => other.id !== run.id && other.startedByAgent?.requestId === requestId,
            );
            if (duplicate) throw new Error("Contrainte d'unicité : une demande, une exécution.");
          }
          // Comme l'index unique partiel « une seule exécution active par tâche ».
          const second =
            isRunActive(run) &&
            [...s.workflowRuns.values()].some(
              (other) => other.id !== run.id && other.taskId === run.taskId && isRunActive(other),
            );
          if (second)
            throw new Error("Contrainte d'unicité : une seule exécution active par tâche.");
          s.workflowRuns.set(run.id, run);
        }),
    };
  }

  private routineRepository(): RoutineRepository {
    const dueFirst = (a: Routine, b: Routine) =>
      (a.nextDueAt as number) - (b.nextDueAt as number) || (a.id < b.id ? -1 : 1);
    return {
      get: async (id) => this.view().routines.get(id) ?? null,
      getForUpdate: async (id) => {
        await this.lock("routine", id);
        return this.view().routines.get(id) ?? null;
      },
      list: async () => byCreation(this.view().routines.values()),
      listDue: async (now) =>
        [...this.view().routines.values()]
          .filter(
            (routine) =>
              routine.status === "active" && routine.nextDueAt !== null && routine.nextDueAt <= now,
          )
          .sort(dueFirst),
      save: async (routine) =>
        this.write((s) => {
          if (!s.offices.has(routine.officeId))
            throw new Error("Clé étrangère : bureau inexistant.");
          if (routine.assignee.kind === "agent" && !s.agents.has(routine.assignee.agentId)) {
            throw new Error("Clé étrangère : agent inexistant.");
          }
          s.routines.set(routine.id, routine);
        }),
      listByOffice: async (officeId) =>
        byCreation(this.view().routines.values()).filter((r) => r.officeId === officeId),
      listByAssignedAgent: async (agentId) =>
        byCreation(this.view().routines.values()).filter(
          (r) => r.assignee.kind === "agent" && r.assignee.agentId === agentId,
        ),
      delete: async (id) =>
        this.write((s) => {
          const referenced = [...s.tasks.values()].some((t) => t.routine?.routineId === id);
          if (referenced)
            throw new Error("Clé étrangère : la routine a encore des tâches (RESTRICT).");
          s.routineSkips = s.routineSkips.filter((skip) => skip.routineId !== id);
          s.routines.delete(id);
        }),
      mergeSkip: async (routineId, previousDueAt, skip) =>
        this.write((s) => {
          s.routineSkips = s.routineSkips.filter(
            (other) => !(other.routineId === routineId && other.dueAt === previousDueAt),
          );
          s.routineSkips.push({ routineId, ...skip });
        }),
      recordSkip: async (routineId, skip) =>
        this.write((s) => {
          if (!s.routines.has(routineId)) throw new Error("Clé étrangère : routine inexistante.");
          const known = s.routineSkips.some(
            (other) => other.routineId === routineId && other.dueAt === skip.dueAt,
          );
          if (!known) s.routineSkips.push({ routineId, ...skip });
        }),
      latestSkip: async (routineId) => latestSkips(this.view(), routineId, 1)[0] ?? null,
      listSkips: async (routineId, limit) => latestSkips(this.view(), routineId, limit),
    };
  }

  private taskRepository(): TaskRepository {
    return {
      get: async (id) => this.view().tasks.get(id) ?? null,
      getForUpdate: async (id) => {
        await this.lock("task", id);
        return this.view().tasks.get(id) ?? null;
      },
      lockDispatch: () => this.lock("task-dispatch", "*"),
      list: async (filter) => {
        const matching = byCreation(this.view().tasks.values()).filter(
          (t) =>
            (filter?.officeId === undefined || t.officeId === filter.officeId) &&
            (filter?.agentId === undefined || t.agentId === filter.agentId) &&
            (filter?.groupId === undefined || t.groupId === filter.groupId) &&
            (filter?.completedSince === undefined ||
              t.status !== "done" ||
              t.completedAt === null ||
              t.completedAt >= filter.completedSince) &&
            (filter?.status === undefined || t.status === filter.status),
        );
        const offset = filter?.offset ?? 0;
        return filter?.limit === undefined
          ? matching.slice(offset)
          : matching.slice(offset, offset + filter.limit);
      },
      listByRoutine: async (routineId, limit) =>
        [...this.view().tasks.values()]
          .filter((t) => t.routine?.routineId === routineId)
          .sort(
            (a, b) =>
              (b.routine?.dueAt as number) - (a.routine?.dueAt as number) || (a.id < b.id ? 1 : -1),
          )
          .slice(0, limit),
      listAwaitingAnswer: async () =>
        byCreation(this.view().tasks.values()).filter((t) => t.pendingQuestion !== null),
      findByAgentRequest: async (requestId) =>
        [...this.view().tasks.values()].find((t) => t.createdByAgent?.requestId === requestId) ??
        null,
      countCreatedFromSource: async (sourceTaskId) =>
        [...this.view().tasks.values()].filter(
          (t) => t.createdByAgent?.sourceTaskId === sourceTaskId,
        ).length,
      countOpenByAgent: async (agentId) =>
        [...this.view().tasks.values()].filter(
          (t) => t.agentId === agentId && (t.status === "todo" || t.status === "in_progress"),
        ).length,
      countByOffice: async (officeId) =>
        [...this.view().tasks.values()].filter((t) => t.officeId === officeId).length,
      moveToOffice: async (fromOfficeId, toOfficeId) =>
        this.write((s) => {
          for (const task of s.tasks.values()) {
            if (task.officeId !== fromOfficeId) continue;
            s.tasks.set(task.id, { ...task, officeId: toOfficeId, groupId: null });
          }
        }),
      countEngagedByOffice: async (officeId) =>
        [...this.view().tasks.values()].filter(
          (t) =>
            t.officeId === officeId &&
            (t.status === "in_progress" ||
              (t.status === "todo" && (t.agentId !== null || t.groupId !== null))),
        ).length,
      save: async (task) =>
        this.write((s) => {
          if (!s.offices.has(task.officeId)) throw new Error("Clé étrangère : bureau inexistant.");
          if (task.agentId !== null && !s.agents.has(task.agentId)) {
            throw new Error("Clé étrangère : agent inexistant.");
          }
          if (task.groupId !== null && !s.agentGroups.has(task.groupId)) {
            throw new Error("Clé étrangère : groupe inexistant.");
          }
          if (task.routine) {
            if (!s.routines.has(task.routine.routineId)) {
              throw new Error("Clé étrangère : routine inexistante.");
            }
            // Comme l'index unique partiel `tasks_routine_due_unique` : une échéance programmée,
            // une tâche (les exécutions manuelles n'y comptent pas).
            const { routineId, dueAt, manual } = task.routine;
            const duplicate =
              !manual &&
              [...s.tasks.values()].some(
                (other) =>
                  other.id !== task.id &&
                  other.routine?.routineId === routineId &&
                  !other.routine.manual &&
                  other.routine.dueAt === dueAt,
              );
            if (duplicate) throw new Error("Contrainte d'unicité : une échéance, une tâche.");
          }
          if (task.createdByAgent) {
            // Comme l'index unique `tasks_created_by_agent_request_unique` : une demande, une tâche.
            const { requestId } = task.createdByAgent;
            const duplicate = [...s.tasks.values()].some(
              (other) => other.id !== task.id && other.createdByAgent?.requestId === requestId,
            );
            if (duplicate) throw new Error("Contrainte d'unicité : une demande, une tâche.");
          }
          s.tasks.set(task.id, task);
        }),
      detachGroup: async (groupId) =>
        this.write((s) => {
          for (const task of s.tasks.values()) {
            if (task.groupId === groupId) s.tasks.set(task.id, { ...task, groupId: null });
          }
        }),
      detachRoutine: async (routineId) =>
        this.write((s) => {
          for (const task of s.tasks.values()) {
            if (task.routine?.routineId === routineId)
              s.tasks.set(task.id, { ...task, routine: null });
          }
        }),
      delete: async (id) =>
        this.write((s) => {
          s.tasks.delete(id);
          // Comme ON DELETE CASCADE des exécutions de workflow.
          for (const run of [...s.workflowRuns.values()]) {
            if (run.taskId === id) s.workflowRuns.delete(run.id);
          }
          // Comme ON DELETE CASCADE des livrables (#124).
          s.deliverables = s.deliverables.filter((d) => d.taskId !== id);
        }),
    };
  }

  private toolRepository(): CompanyToolRepository {
    return {
      get: async (id) => this.view().tools.get(id) ?? null,
      list: async () => byId(this.view().tools.values()),
      save: async (tool) => this.write((s) => void s.tools.set(tool.id, tool)),
      delete: async (id) => this.write((s) => void s.tools.delete(id)),
      lockChanges: () => this.lock("tool-changes", "*"),
    };
  }

  private deliverableRepository(): DeliverableRepository {
    return {
      moveToOffice: async (fromOfficeId, toOfficeId) =>
        this.write((s) => {
          s.deliverables = s.deliverables.map((d) =>
            d.officeId === fromOfficeId ? { ...d, officeId: toOfficeId } : d,
          );
        }),
      saveAll: async (deliverables) =>
        this.write((s) => {
          for (const deliverable of deliverables) {
            // Comme les clés étrangères composites (entreprise + tâche / bureau / agent).
            if (!s.tasks.has(deliverable.taskId))
              throw new Error("Clé étrangère : tâche inexistante.");
            if (!s.offices.has(deliverable.officeId)) {
              throw new Error("Clé étrangère : bureau inexistant.");
            }
            if (deliverable.agentId !== null && !s.agents.has(deliverable.agentId)) {
              throw new Error("Clé étrangère : agent inexistant.");
            }
            // Comme `ON CONFLICT (task_id, path) DO UPDATE` : seul l'identifiant est gardé.
            const known = s.deliverables.findIndex(
              (d) => d.taskId === deliverable.taskId && d.path === deliverable.path,
            );
            const previous = s.deliverables[known];
            if (previous) {
              s.deliverables[known] = {
                ...previous,
                title: deliverable.title,
                bytes: deliverable.bytes,
                origin: deliverable.origin,
                kind: deliverable.kind,
                agentId: deliverable.agentId,
                officeId: deliverable.officeId,
                workingDirectory: deliverable.workingDirectory,
                createdAt: deliverable.createdAt,
              };
            } else {
              s.deliverables.push(deliverable);
            }
          }
        }),
      list: async ({ officeId, agentId, taskId, kind, text, limit, offset = 0 }) => {
        const needle = text?.toLowerCase();
        return this.view()
          .deliverables.filter(
            (d) =>
              (officeId === undefined || d.officeId === officeId) &&
              (agentId === undefined || d.agentId === agentId) &&
              (taskId === undefined || d.taskId === taskId) &&
              (kind === undefined || d.kind === kind) &&
              (needle === undefined ||
                d.title.toLowerCase().includes(needle) ||
                d.path.toLowerCase().includes(needle)),
          )
          .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
          .slice(offset, offset + limit);
      },
    };
  }

  private agentConversationRepository(): AgentConversationRepository {
    const all = () => [...this.view().agentConversations.values()];
    const active = (agentId: Id) =>
      all().find((c) => c.agentId === agentId && c.endedAt === null) ?? null;
    const messages = (conversationId: Id) =>
      [...this.view().agentMessages.values()]
        .filter((m) => m.conversationId === conversationId)
        .sort((a, b) => a.seq - b.seq);
    return {
      get: async (id) => this.view().agentConversations.get(id) ?? null,
      getForUpdate: async (id) => {
        await this.lock("agent-conversation", id);
        return this.view().agentConversations.get(id) ?? null;
      },
      getActive: async (agentId) => active(agentId),
      getActiveForUpdate: async (agentId) => {
        const current = active(agentId);
        if (!current) return null;
        await this.lock("agent-conversation", current.id);
        return this.view().agentConversations.get(current.id) ?? null;
      },
      lockActivation: (agentId) => this.lock("agent-conversation-activation", agentId),
      save: async (conversation) =>
        this.write((s) => void s.agentConversations.set(conversation.id, conversation)),
      delete: async (id) => this.write((s) => dropAgentConversation(s, id)),
      list: async (agentId, { before, limit }) =>
        all()
          .filter((c) => c.agentId === agentId && c.createdAt < (before ?? Infinity))
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, limit),
      saveMessage: async (message) =>
        this.write((s) => void s.agentMessages.set(message.id, message)),
      findReply: async (conversationId, requestId) =>
        messages(conversationId).find((m) => m.requestId === requestId) ?? null,
      listMessagesBefore: async (conversationId, { before, limit }) =>
        messages(conversationId)
          .filter((m) => m.seq < (before ?? Infinity))
          .reverse()
          .slice(0, limit),
      listMessagesAfter: async (conversationId, afterSeq) =>
        messages(conversationId).filter((m) => m.seq > afterSeq),
    };
  }

  private conversationRepository(): ConversationRepository {
    const active = (conversations: Map<Id, Conversation>) =>
      [...conversations.values()].find((conversation) => conversation.endedAt === null) ?? null;
    return {
      get: async (id) => this.view().conversations.get(id) ?? null,
      getForUpdate: async (id) => {
        await this.lock("conversation", id);
        return this.view().conversations.get(id) ?? null;
      },
      getActive: async () => active(this.view().conversations),
      getActiveForUpdate: async () => {
        const current = active(this.view().conversations);
        if (!current) return null;
        await this.lock("conversation", current.id);
        // Relue après le verrou : une autre transaction a pu l'écrire ou la terminer entre-temps.
        return this.view().conversations.get(current.id) ?? null;
      },
      lockActivation: () => this.lock("conversation-activation", "*"),
      save: async (conversation) =>
        this.write((s) => {
          // Comme l'index partiel `conversations_one_active`.
          const other = active(s.conversations);
          if (conversation.endedAt === null && other && other.id !== conversation.id) {
            throw new Error("Une conversation est déjà ouverte.");
          }
          s.conversations.set(conversation.id, conversation);
        }),
    };
  }

  private conversationMessageRepository(): ConversationMessageRepository {
    return {
      get: async (id) => this.view().conversationMessages.get(id) ?? null,
      getForUpdate: async (id) => {
        await this.lock("conversation-message", id);
        return this.view().conversationMessages.get(id) ?? null;
      },
      save: async (message) =>
        this.write((s) => {
          // Comme la clé étrangère composite (entreprise + conversation) et l'unicité (conversation, numéro).
          if (!s.conversations.has(message.conversationId)) {
            throw new Error("Clé étrangère : conversation inexistante.");
          }
          const clash = [...s.conversationMessages.values()].some(
            (other) =>
              other.id !== message.id &&
              other.conversationId === message.conversationId &&
              other.seq === message.seq,
          );
          if (clash) throw new Error("Numéro d'ordre déjà pris dans cette conversation.");
          // Comme l'unicité (conversation, requestId) ; les messages sans requestId sont libres.
          const requestClash =
            message.requestId !== undefined &&
            [...s.conversationMessages.values()].some(
              (other) =>
                other.id !== message.id &&
                other.conversationId === message.conversationId &&
                other.requestId === message.requestId,
            );
          if (requestClash) throw new Error("Demande déjà enregistrée dans cette conversation.");
          s.conversationMessages.set(message.id, message);
        }),
      listBefore: async (conversationId, { before, limit }) =>
        [...this.view().conversationMessages.values()]
          .filter(
            (m) => m.conversationId === conversationId && (before === undefined || m.seq < before),
          )
          .sort((a, b) => b.seq - a.seq)
          .slice(0, limit),
      listAfter: async (conversationId, afterSeq) =>
        [...this.view().conversationMessages.values()]
          .filter((m) => m.conversationId === conversationId && m.seq > afterSeq)
          .sort((a, b) => a.seq - b.seq),
      findByRequestId: async (conversationId, requestId) =>
        [...this.view().conversationMessages.values()].find(
          (m) => m.conversationId === conversationId && m.requestId === requestId,
        ) ?? null,
      countCeoAfter: async (conversationId, afterSeq) =>
        [...this.view().conversationMessages.values()].filter(
          (m) => m.conversationId === conversationId && m.author === "ceo" && m.seq > afterSeq,
        ).length,
    };
  }

  private activityRepository(): ActivityLogRepository {
    return {
      append: async (entry) => this.write((s) => void s.activity.push(entry)),
      list: async ({ officeId, agentId, taskId, before, limit }) => {
        const all = this.view().activity;
        const newestFirst = (a: ActivityEntry, b: ActivityEntry) =>
          b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
        const cursor = before === undefined ? null : (all.find((e) => e.id === before) ?? null);
        if (before !== undefined && !cursor) return [];
        return all
          .filter(
            (e) =>
              (officeId === undefined || e.officeId === officeId) &&
              (agentId === undefined || e.agentId === agentId) &&
              (taskId === undefined || e.taskId === taskId) &&
              (!cursor || newestFirst(cursor, e) < 0),
          )
          .sort(newestFirst)
          .slice(0, limit);
      },
    };
  }
}
