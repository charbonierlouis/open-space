import type { AgentConversation, AgentMessage } from "../../domain/agent-conversation";
import type { Id } from "@open-space/shared/domain";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  CeoOfficeExistsError,
  ProfileAlreadyHiredError,
  SlotTakenError,
  type ActivityLogRepository,
  type AgentGroupRepository,
  type AgentLimitReader,
  type AgentRepository,
  type BreakRoomRepository,
  type CompanyRepository,
  type CompanyToolRepository,
  type ConversationMessageRepository,
  type ConversationRepository,
  type AgentConversationRepository,
  type CustomProfileRepository,
  type DeliverableQuery,
  type DeliverableRepository,
  type WorkflowRepository,
  type WorkflowRunRepository,
  type OfficeRepository,
  type RoutineRepository,
  type TaskFilter,
  type TaskRepository,
} from "../../application/ports";
import type { ActivityEntry } from "../../domain/activity";
import type { Agent } from "../../domain/agent";
import type { AgentGroup } from "../../domain/agent-group";
import { AMBIANCES, DEFAULT_AMBIANCE } from "../../domain/ambiance";
import { DEFAULT_AGENT_LIMIT } from "../../domain/agent-limit";
import type { BreakRoom } from "../../domain/break-room";
import type { TaskDeliverable } from "../../domain/deliverable";
import type { Company } from "../../domain/company";
import type { Conversation, ConversationMessage } from "../../domain/conversation";
import type { CustomProfile } from "../../domain/custom-profile";
import type { Office } from "../../domain/office";
import type { Routine, RoutineSkip } from "../../domain/routine";
import type { Task } from "../../domain/task";
import type { ToolRef } from "../../domain/tool";
import type { Workflow } from "../../domain/workflow";
import type { WorkflowRun } from "../../domain/workflow-run";
import type { Database } from "./database";
import {
  fromActivityEntry,
  fromAgent,
  fromAgentGroup,
  fromCompany,
  fromConversation,
  fromConversationMessage,
  fromAgentConversation,
  fromAgentMessage,
  toAgentConversation,
  toAgentMessage,
  fromCustomProfile,
  fromDeliverable,
  fromTool,
  fromWorkflow,
  fromWorkflowRun,
  fromOffice,
  fromRoutine,
  fromTask,
  toActivityEntry,
  toAgent,
  toAgentGroup,
  toCompany,
  toConversation,
  toConversationMessage,
  toCustomProfile,
  toDeliverable,
  toTool,
  toWorkflow,
  toWorkflowRun,
  toOffice,
  toRoutine,
  toRoutineSkip,
  toTask,
} from "./mappers";
import {
  activityEntries,
  agentGroupMembers,
  agentGroups,
  agents,
  breakRooms,
  companies,
  companyTools,
  agentConversationMessages,
  agentConversations,
  conversationMessages,
  conversations,
  customProfiles,
  deliverables,
  offices,
  routines,
  routineSkips,
  tasks,
  workflowRuns,
  workflows,
} from "./schema";

/**
 * Mise à jour d'un upsert : tout sauf l'identifiant, la date de création et l'entreprise (une ligne
 * ne change jamais d'entreprise).
 */
function withoutIdentity<T extends { id: string; createdAt: Date; companyId: string }>(row: T) {
  const { id: _id, createdAt: _createdAt, companyId: _companyId, ...changes } = row;
  void _id;
  void _createdAt;
  void _companyId;
  return changes;
}

/**
 * Verrou consultatif de transaction (`pg_advisory_xact_lock`) propre à une entreprise : libéré au
 * commit ou rollback, sans table ni migration. La clé est un hachage stable de « ressource +
 * entreprise » : deux entreprises ne se bloquent jamais (une collision de hachage ne ferait que
 * les sérialiser, sans erreur).
 */
function lockForCompany(db: Database, resource: string, companyId: Id): Promise<unknown> {
  return db.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`open-space:${resource}:${companyId}`}))`,
  );
}

const SLOT_UNIQUE_CONSTRAINT = "offices_slot_unique";
const SINGLE_CEO_OFFICE_INDEX = "offices_single_ceo";
const AGENT_PROFILE_UNIQUE_INDEX = "agents_company_profile_unique";

/**
 * Violation d'une contrainte d'unicité (SQLSTATE 23505) nommée. Drizzle enveloppe l'erreur du
 * driver (`cause`) ; PGlite et `pg` exposent tous deux `code` et `constraint`.
 */
function isUniqueViolation(error: unknown, constraintName: string): boolean {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };
    if (code === "23505" && constraint === constraintName) return true;
  }
  return false;
}

export class DrizzleBreakRoomRepository implements BreakRoomRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  async get(): Promise<BreakRoom | null> {
    const [row] = await this.db
      .select()
      .from(breakRooms)
      .where(eq(breakRooms.companyId, this.companyId));
    return row
      ? { slot: { x: row.slotX, y: row.slotY }, createdAt: row.createdAt.getTime() }
      : null;
  }

  async save({ slot, createdAt }: BreakRoom): Promise<void> {
    await this.db.insert(breakRooms).values({
      companyId: this.companyId,
      slotX: slot.x,
      slotY: slot.y,
      createdAt: new Date(createdAt),
    });
  }

  async delete(): Promise<void> {
    await this.db.delete(breakRooms).where(eq(breakRooms.companyId, this.companyId));
  }
}

/**
 * L'ambiance par défaut peut n'être que le repli d'affichage d'une valeur inconnue (#439) : elle ne
 * remplace alors pas la valeur enregistrée. Toute autre ambiance choisie est écrite.
 */
const keepingUnknownAmbiance = ({ ambiance }: Office) =>
  ambiance === DEFAULT_AMBIANCE
    ? sql`CASE WHEN ${inArray(offices.ambiance, [...AMBIANCES])} THEN excluded.ambiance ELSE ${offices.ambiance} END`
    : ambiance;

export class DrizzleOfficeRepository implements OfficeRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  /** Une ligne n'est visible que dans son entreprise : l'identifiant d'une autre est introuvable. */
  private mine(id: Id): SQL | undefined {
    return and(eq(offices.id, id), eq(offices.companyId, this.companyId));
  }

  async get(id: Id): Promise<Office | null> {
    const [row] = await this.db.select().from(offices).where(this.mine(id));
    return row ? toOffice(row) : null;
  }

  async getForUpdate(id: Id): Promise<Office | null> {
    const [row] = await this.db.select().from(offices).where(this.mine(id)).for("update");
    return row ? toOffice(row) : null;
  }

  async lockCreation(): Promise<void> {
    await lockForCompany(this.db, "office-creation", this.companyId);
  }

  async list(): Promise<Office[]> {
    const rows = await this.db
      .select()
      .from(offices)
      .where(eq(offices.companyId, this.companyId))
      .orderBy(asc(offices.createdAt), asc(offices.id));
    return rows.map(toOffice);
  }

  async count(): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(offices)
      .where(eq(offices.companyId, this.companyId));
    return row?.value ?? 0;
  }

  async save(office: Office): Promise<void> {
    const row = { ...fromOffice(office), companyId: this.companyId };
    try {
      // SAVEPOINT : une violation d'unicité n'avorte que l'insertion, la transaction de l'appelant
      // reste utilisable (le cas d'usage traduit SlotTakenError en erreur métier et continue).
      const written = await this.db.transaction((nested) =>
        nested
          .insert(offices)
          .values(row)
          .onConflictDoUpdate({
            target: offices.id,
            set: { ...withoutIdentity(row), ambiance: keepingUnknownAmbiance(office) },
            // Jamais d'écrasement d'une ligne d'une autre entreprise.
            setWhere: eq(offices.companyId, this.companyId),
          })
          .returning({ id: offices.id }),
      );
      assertWritten(written, "bureau", office.id);
    } catch (error) {
      if (isUniqueViolation(error, SLOT_UNIQUE_CONSTRAINT)) throw new SlotTakenError();
      if (isUniqueViolation(error, SINGLE_CEO_OFFICE_INDEX)) throw new CeoOfficeExistsError();
      throw error;
    }
  }

  async delete(id: Id): Promise<void> {
    // Les routines du bureau sont supprimées avant par `CloseOffice` (verrouillées, tâches détachées) :
    // la clé étrangère les refuse sinon, il n'y a pas de cascade cachée ici.
    await this.db.delete(offices).where(this.mine(id));
  }
}

/**
 * Un upsert dont la clause `setWhere` écarte la ligne (identifiant déjà pris par une autre
 * entreprise) n'écrit rien : on le signale au lieu de l'ignorer en silence.
 */
function assertWritten(written: readonly unknown[], what: string, id: Id): void {
  if (written.length === 0) {
    throw new Error(`Écriture refusée : le ${what} ${id} appartient à une autre entreprise.`);
  }
}

export class DrizzleCustomProfileRepository implements CustomProfileRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  async list(): Promise<CustomProfile[]> {
    const rows = await this.db
      .select()
      .from(customProfiles)
      .where(eq(customProfiles.companyId, this.companyId))
      .orderBy(asc(customProfiles.createdAt), asc(customProfiles.id));
    return rows.map(toCustomProfile);
  }

  async save(profile: CustomProfile): Promise<void> {
    const row = { ...fromCustomProfile(profile), companyId: this.companyId };
    const written = await this.db
      .insert(customProfiles)
      .values(row)
      .onConflictDoUpdate({
        target: customProfiles.id,
        set: withoutIdentity(row),
        setWhere: eq(customProfiles.companyId, this.companyId),
      })
      .returning({ id: customProfiles.id });
    assertWritten(written, "profil", profile.id);
  }
}

/** Outils de l'entreprise (#116) : clé (entreprise, identifiant), donc aucune collision entre entreprises. */
export class DrizzleCompanyToolRepository implements CompanyToolRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  async get(id: string): Promise<ToolRef | null> {
    const [row] = await this.db
      .select()
      .from(companyTools)
      .where(and(eq(companyTools.companyId, this.companyId), eq(companyTools.id, id)));
    return row ? toTool(row) : null; // une ligne de connecteur héritée (#290) est ignorée
  }

  async list(): Promise<ToolRef[]> {
    const rows = await this.db
      .select()
      .from(companyTools)
      .where(eq(companyTools.companyId, this.companyId))
      .orderBy(asc(companyTools.id));
    return rows.flatMap((row) => toTool(row) ?? []);
  }

  async save(tool: ToolRef): Promise<void> {
    const row = { ...fromTool(tool), companyId: this.companyId };
    const { id: _id, companyId: _companyId, ...changes } = row;
    void _id;
    void _companyId;
    await this.db
      .insert(companyTools)
      .values(row)
      .onConflictDoUpdate({ target: [companyTools.companyId, companyTools.id], set: changes });
  }

  async delete(id: string): Promise<void> {
    await this.db
      .delete(companyTools)
      .where(and(eq(companyTools.companyId, this.companyId), eq(companyTools.id, id)));
  }

  async lockChanges(): Promise<void> {
    await lockForCompany(this.db, "tool-changes", this.companyId);
  }
}

export class DrizzleWorkflowRepository implements WorkflowRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  /** Une ligne n'est visible que dans son entreprise : l'identifiant d'une autre est introuvable. */
  private mine(id: Id): SQL | undefined {
    return and(eq(workflows.id, id), eq(workflows.companyId, this.companyId));
  }

  async get(id: Id): Promise<Workflow | null> {
    const [row] = await this.db.select().from(workflows).where(this.mine(id));
    return row ? toWorkflow(row) : null;
  }

  async getForUpdate(id: Id): Promise<Workflow | null> {
    const [row] = await this.db.select().from(workflows).where(this.mine(id)).for("update");
    return row ? toWorkflow(row) : null;
  }

  async list(): Promise<Workflow[]> {
    const rows = await this.db
      .select()
      .from(workflows)
      .where(eq(workflows.companyId, this.companyId))
      .orderBy(asc(workflows.createdAt), asc(workflows.id));
    return rows.map(toWorkflow);
  }

  async findByAgentRequest(requestId: string): Promise<Workflow | null> {
    const [row] = await this.db
      .select()
      .from(workflows)
      .where(
        and(
          eq(workflows.companyId, this.companyId),
          eq(workflows.createdByAgentRequestId, requestId),
        ),
      );
    return row ? toWorkflow(row) : null;
  }

  async countCreatedFromSource(sourceTaskId: Id): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(workflows)
      .where(
        and(
          eq(workflows.companyId, this.companyId),
          eq(workflows.createdByAgentSourceTaskId, sourceTaskId),
        ),
      );
    return row?.value ?? 0;
  }

  async save(workflow: Workflow): Promise<void> {
    const row = { ...fromWorkflow(workflow), companyId: this.companyId };
    const written = await this.db
      .insert(workflows)
      .values(row)
      .onConflictDoUpdate({
        target: workflows.id,
        set: withoutIdentity(row),
        setWhere: eq(workflows.companyId, this.companyId),
      })
      .returning({ id: workflows.id });
    assertWritten(written, "workflow", workflow.id);
  }

  async delete(id: Id): Promise<void> {
    await this.db.delete(workflows).where(this.mine(id));
  }
}

export class DrizzleWorkflowRunRepository implements WorkflowRunRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  private mine(...conditions: (SQL | undefined)[]): SQL | undefined {
    return and(eq(workflowRuns.companyId, this.companyId), ...conditions);
  }

  async get(id: Id): Promise<WorkflowRun | null> {
    const [row] = await this.db
      .select()
      .from(workflowRuns)
      .where(this.mine(eq(workflowRuns.id, id)));
    return row ? toWorkflowRun(row) : null;
  }

  async getActiveByTask(taskId: Id): Promise<WorkflowRun | null> {
    const [row] = await this.db
      .select()
      .from(workflowRuns)
      .where(
        this.mine(
          eq(workflowRuns.taskId, taskId),
          inArray(workflowRuns.status, ["running", "paused"]),
        ),
      );
    return row ? toWorkflowRun(row) : null;
  }

  async latestByTask(taskId: Id): Promise<WorkflowRun | null> {
    const [row] = await this.db
      .select()
      .from(workflowRuns)
      .where(this.mine(eq(workflowRuns.taskId, taskId)))
      .orderBy(desc(workflowRuns.createdAt), desc(workflowRuns.id))
      .limit(1);
    return row ? toWorkflowRun(row) : null;
  }

  async listLatestByTasks(taskIds: readonly Id[]): Promise<WorkflowRun[]> {
    if (taskIds.length === 0) return [];
    const rows = await this.db
      .selectDistinctOn([workflowRuns.taskId])
      .from(workflowRuns)
      .where(this.mine(inArray(workflowRuns.taskId, [...taskIds])))
      .orderBy(workflowRuns.taskId, desc(workflowRuns.createdAt), desc(workflowRuns.id));
    return rows.map(toWorkflowRun);
  }

  async listActive(): Promise<WorkflowRun[]> {
    const rows = await this.db
      .select()
      .from(workflowRuns)
      .where(this.mine(inArray(workflowRuns.status, ["running", "paused"])))
      .orderBy(asc(workflowRuns.createdAt), asc(workflowRuns.id));
    return rows.map(toWorkflowRun);
  }

  async findByAgentRequest(requestId: string): Promise<WorkflowRun | null> {
    const [row] = await this.db
      .select()
      .from(workflowRuns)
      .where(this.mine(eq(workflowRuns.startedByAgentRequestId, requestId)));
    return row ? toWorkflowRun(row) : null;
  }

  async countStartedFromSource(sourceTaskId: Id): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(workflowRuns)
      .where(this.mine(eq(workflowRuns.startedByAgentSourceTaskId, sourceTaskId)));
    return row?.value ?? 0;
  }

  async save(run: WorkflowRun): Promise<void> {
    const row = { ...fromWorkflowRun(run), companyId: this.companyId };
    const written = await this.db
      .insert(workflowRuns)
      .values(row)
      .onConflictDoUpdate({
        target: workflowRuns.id,
        set: withoutIdentity(row),
        setWhere: eq(workflowRuns.companyId, this.companyId),
      })
      .returning({ id: workflowRuns.id });
    assertWritten(written, "exécution de workflow", run.id);
  }
}

export class DrizzleAgentRepository implements AgentRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  private mine(id: Id): SQL | undefined {
    return and(eq(agents.id, id), eq(agents.companyId, this.companyId));
  }

  async get(id: Id): Promise<Agent | null> {
    const [row] = await this.db.select().from(agents).where(this.mine(id));
    return row ? toAgent(row) : null;
  }

  async getForUpdate(id: Id): Promise<Agent | null> {
    const [row] = await this.db.select().from(agents).where(this.mine(id)).for("update");
    return row ? toAgent(row) : null;
  }

  async lockNames(): Promise<void> {
    await lockForCompany(this.db, "agent-names", this.companyId);
  }

  async list(filter?: { officeId?: Id | null }): Promise<Agent[]> {
    const inOffice =
      filter?.officeId === undefined
        ? undefined
        : filter.officeId === null
          ? isNull(agents.officeId)
          : eq(agents.officeId, filter.officeId);
    const where = and(eq(agents.companyId, this.companyId), inOffice);
    const rows = await this.db
      .select()
      .from(agents)
      .where(where)
      .orderBy(asc(agents.createdAt), asc(agents.id));
    return rows.map(toAgent);
  }

  async countByOffice(officeId: Id): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(agents)
      .where(and(eq(agents.officeId, officeId), eq(agents.companyId, this.companyId)));
    return row?.value ?? 0;
  }

  async save(agent: Agent): Promise<void> {
    const row = { ...fromAgent(agent), companyId: this.companyId };
    try {
      // SAVEPOINT : une violation d'unicité n'avorte que l'insertion, la transaction de l'appelant
      // reste utilisable (le cas d'usage traduit ProfileAlreadyHiredError en erreur métier).
      const written = await this.db.transaction((nested) =>
        nested
          .insert(agents)
          .values(row)
          .onConflictDoUpdate({
            target: agents.id,
            set: withoutIdentity(row),
            setWhere: eq(agents.companyId, this.companyId),
          })
          .returning({ id: agents.id }),
      );
      assertWritten(written, "agent", agent.id);
    } catch (error) {
      if (isUniqueViolation(error, AGENT_PROFILE_UNIQUE_INDEX))
        throw new ProfileAlreadyHiredError();
      throw error;
    }
  }

  async delete(id: Id): Promise<void> {
    // Les tâches de l'agent survivent : on vide leur agent_id AVANT (la clé étrangère composite
    // company_id + agent_id refuse de supprimer un agent encore référencé).
    await this.db
      .update(tasks)
      .set({ agentId: null })
      .where(and(eq(tasks.companyId, this.companyId), eq(tasks.agentId, id)));
    // Même chose pour les livrables (#124) : ils restent, sans agent.
    await this.db
      .update(deliverables)
      .set({ agentId: null })
      .where(and(eq(deliverables.companyId, this.companyId), eq(deliverables.agentId, id)));
    // Ses routines sont supprimées avant par `DismissAgent` (verrouillées, tâches détachées) :
    // la clé étrangère les refuse sinon.
    await this.db.delete(agents).where(this.mine(id));
  }
}

export class DrizzleAgentGroupRepository implements AgentGroupRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  private async select(filter?: SQL): Promise<AgentGroup[]> {
    const rows = await this.db
      .select({ group: agentGroups, agentId: agentGroupMembers.agentId })
      .from(agentGroups)
      .leftJoin(
        agentGroupMembers,
        and(
          eq(agentGroupMembers.companyId, agentGroups.companyId),
          eq(agentGroupMembers.groupId, agentGroups.id),
        ),
      )
      .where(and(eq(agentGroups.companyId, this.companyId), filter))
      .orderBy(asc(agentGroups.createdAt), asc(agentGroups.id), asc(agentGroupMembers.position));
    const members = new Map<Id, Id[]>();
    for (const { group, agentId } of rows) {
      const ids = members.get(group.id) ?? [];
      if (agentId !== null) ids.push(agentId);
      members.set(group.id, ids);
    }
    const groups = new Map(rows.map(({ group }) => [group.id, group]));
    return [...groups.values()].map((group) => toAgentGroup(group, members.get(group.id) ?? []));
  }

  async get(id: Id): Promise<AgentGroup | null> {
    return (await this.select(eq(agentGroups.id, id)))[0] ?? null;
  }

  list(): Promise<AgentGroup[]> {
    return this.select();
  }

  listByOffice(officeId: Id): Promise<AgentGroup[]> {
    return this.select(eq(agentGroups.officeId, officeId));
  }

  async save(group: AgentGroup): Promise<void> {
    const row = { ...fromAgentGroup(group), companyId: this.companyId };
    const written = await this.db
      .insert(agentGroups)
      .values(row)
      .onConflictDoUpdate({
        target: agentGroups.id,
        set: withoutIdentity(row),
        setWhere: eq(agentGroups.companyId, this.companyId),
      })
      .returning({ id: agentGroups.id });
    assertWritten(written, "groupe d'agents", group.id);
    await this.db
      .delete(agentGroupMembers)
      .where(
        and(
          eq(agentGroupMembers.companyId, this.companyId),
          eq(agentGroupMembers.groupId, group.id),
        ),
      );
    if (group.memberIds.length === 0) return;
    await this.db.insert(agentGroupMembers).values(
      group.memberIds.map((agentId, position) => ({
        companyId: this.companyId,
        groupId: group.id,
        agentId,
        position,
      })),
    );
  }

  async removeAgent(agentId: Id): Promise<void> {
    await this.db
      .delete(agentGroupMembers)
      .where(
        and(
          eq(agentGroupMembers.companyId, this.companyId),
          eq(agentGroupMembers.agentId, agentId),
        ),
      );
  }

  async delete(id: Id): Promise<void> {
    await this.db
      .delete(agentGroups)
      .where(and(eq(agentGroups.id, id), eq(agentGroups.companyId, this.companyId)));
  }
}

export class DrizzleTaskRepository implements TaskRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  private mine(id: Id): SQL | undefined {
    return and(eq(tasks.id, id), eq(tasks.companyId, this.companyId));
  }

  async get(id: Id): Promise<Task | null> {
    const [row] = await this.db.select().from(tasks).where(this.mine(id));
    return row ? toTask(row) : null;
  }

  async getForUpdate(id: Id): Promise<Task | null> {
    const [row] = await this.db.select().from(tasks).where(this.mine(id)).for("update");
    return row ? toTask(row) : null;
  }

  /** Verrou consultatif de transaction de l'entreprise, clé distincte de celui de la création de bureau. */
  async lockDispatch(): Promise<void> {
    await lockForCompany(this.db, "task-dispatch", this.companyId);
  }

  async list(filter?: TaskFilter): Promise<Task[]> {
    const conditions: SQL[] = [eq(tasks.companyId, this.companyId)];
    if (filter?.officeId !== undefined) conditions.push(eq(tasks.officeId, filter.officeId));
    if (filter?.agentId !== undefined) conditions.push(eq(tasks.agentId, filter.agentId));
    if (filter?.groupId !== undefined) conditions.push(eq(tasks.groupId, filter.groupId));
    if (filter?.status !== undefined) conditions.push(eq(tasks.status, filter.status));
    if (filter?.completedSince !== undefined) {
      // Même repli que `toTask` : une tâche validée pendant le déploiement n'a pas de date de fin.
      const since = new Date(filter.completedSince).toISOString();
      conditions.push(
        sql`(${tasks.status} <> 'done' OR coalesce(${tasks.completedAt}, ${tasks.updatedAt}) >= ${since})`,
      );
    }
    const ordered = this.db
      .select()
      .from(tasks)
      .where(and(...conditions))
      .orderBy(asc(tasks.createdAt), asc(tasks.id));
    const limited = filter?.limit === undefined ? ordered : ordered.limit(filter.limit).$dynamic();
    const rows = await (filter?.offset === undefined ? limited : limited.offset(filter.offset));
    return rows.map(toTask);
  }

  async listByRoutine(routineId: Id, limit: number): Promise<Task[]> {
    const rows = await this.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.companyId, this.companyId), eq(tasks.routineId, routineId)))
      .orderBy(desc(tasks.routineDueAt), desc(tasks.id))
      .limit(limit);
    return rows.map(toTask);
  }

  async listAwaitingAnswer(): Promise<Task[]> {
    const rows = await this.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.companyId, this.companyId), isNotNull(tasks.pendingQuestion)))
      .orderBy(asc(tasks.createdAt), asc(tasks.id));
    return rows.map(toTask);
  }

  async detachRoutine(routineId: Id): Promise<void> {
    // La clé composite (company_id, routine_id) ne peut pas faire « SET NULL » sans toucher à
    // company_id : on vide le lien à la main.
    await this.db
      .update(tasks)
      .set({ routineId: null, routineDueAt: null, routineManual: false })
      .where(and(eq(tasks.companyId, this.companyId), eq(tasks.routineId, routineId)));
  }

  async detachGroup(groupId: Id): Promise<void> {
    await this.db
      .update(tasks)
      .set({ groupId: null })
      .where(and(eq(tasks.companyId, this.companyId), eq(tasks.groupId, groupId)));
  }

  async findByAgentRequest(requestId: string): Promise<Task | null> {
    const [row] = await this.db
      .select()
      .from(tasks)
      .where(
        and(eq(tasks.companyId, this.companyId), eq(tasks.createdByAgentRequestId, requestId)),
      );
    return row ? toTask(row) : null;
  }

  async countCreatedFromSource(sourceTaskId: Id): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(tasks)
      .where(
        and(
          eq(tasks.companyId, this.companyId),
          eq(tasks.createdByAgentSourceTaskId, sourceTaskId),
        ),
      );
    return row?.value ?? 0;
  }

  async countOpenByAgent(agentId: Id): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(tasks)
      .where(
        and(
          eq(tasks.companyId, this.companyId),
          eq(tasks.agentId, agentId),
          inArray(tasks.status, ["todo", "in_progress"]),
        ),
      );
    return row?.value ?? 0;
  }

  async countByOffice(officeId: Id): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(tasks)
      .where(and(eq(tasks.companyId, this.companyId), eq(tasks.officeId, officeId)));
    return row?.value ?? 0;
  }

  async moveToOffice(fromOfficeId: Id, toOfficeId: Id): Promise<void> {
    await this.db
      .update(tasks)
      .set({ officeId: toOfficeId, groupId: null })
      .where(and(eq(tasks.companyId, this.companyId), eq(tasks.officeId, fromOfficeId)));
  }

  async countEngagedByOffice(officeId: Id): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(tasks)
      .where(
        and(
          eq(tasks.companyId, this.companyId),
          eq(tasks.officeId, officeId),
          or(
            eq(tasks.status, "in_progress"),
            and(eq(tasks.status, "todo"), or(isNotNull(tasks.agentId), isNotNull(tasks.groupId))),
          ),
        ),
      );
    return row?.value ?? 0;
  }

  async save(task: Task): Promise<void> {
    const row = { ...fromTask(task), companyId: this.companyId };
    const written = await this.db
      .insert(tasks)
      .values(row)
      .onConflictDoUpdate({
        target: tasks.id,
        set: withoutIdentity(row),
        setWhere: eq(tasks.companyId, this.companyId),
      })
      .returning({ id: tasks.id });
    assertWritten(written, "tâche", task.id);
  }

  async delete(id: Id): Promise<void> {
    await this.db.delete(tasks).where(this.mine(id));
  }
}

/** Texte littéral pour un `LIKE` : `\`, `%` et `_` perdent leur sens de joker. */
const likeContains = (text: string): string => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

export class DrizzleRoutineRepository implements RoutineRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  /** Une ligne n'est visible que dans son entreprise : l'identifiant d'une autre est introuvable. */
  private mine(id: Id): SQL | undefined {
    return and(eq(routines.id, id), eq(routines.companyId, this.companyId));
  }

  async get(id: Id): Promise<Routine | null> {
    const [row] = await this.db.select().from(routines).where(this.mine(id));
    return row ? toRoutine(row) : null;
  }

  async getForUpdate(id: Id): Promise<Routine | null> {
    const [row] = await this.db.select().from(routines).where(this.mine(id)).for("update");
    return row ? toRoutine(row) : null;
  }

  async list(): Promise<Routine[]> {
    const rows = await this.db
      .select()
      .from(routines)
      .where(eq(routines.companyId, this.companyId))
      .orderBy(asc(routines.createdAt), asc(routines.id));
    return rows.map(toRoutine);
  }

  async listDue(now: number): Promise<Routine[]> {
    const rows = await this.db
      .select()
      .from(routines)
      .where(
        and(
          eq(routines.companyId, this.companyId),
          eq(routines.status, "active"),
          isNotNull(routines.nextDueAt),
          lte(routines.nextDueAt, new Date(now)),
        ),
      )
      .orderBy(asc(routines.nextDueAt), asc(routines.id));
    return rows.map(toRoutine);
  }

  async save(routine: Routine): Promise<void> {
    const row = { ...fromRoutine(routine), companyId: this.companyId };
    const written = await this.db
      .insert(routines)
      .values(row)
      .onConflictDoUpdate({
        target: routines.id,
        set: withoutIdentity(row),
        setWhere: eq(routines.companyId, this.companyId),
      })
      .returning({ id: routines.id });
    assertWritten(written, "routine", routine.id);
  }

  async listByOffice(officeId: Id): Promise<Routine[]> {
    const rows = await this.db
      .select()
      .from(routines)
      .where(and(eq(routines.companyId, this.companyId), eq(routines.officeId, officeId)))
      .orderBy(asc(routines.createdAt), asc(routines.id));
    return rows.map(toRoutine);
  }

  async listByAssignedAgent(agentId: Id): Promise<Routine[]> {
    const rows = await this.db
      .select()
      .from(routines)
      .where(and(eq(routines.companyId, this.companyId), eq(routines.assigneeAgentId, agentId)))
      .orderBy(asc(routines.createdAt), asc(routines.id));
    return rows.map(toRoutine);
  }

  async delete(id: Id): Promise<void> {
    // Les échéances sautées partent en cascade ; une tâche liée refuse (RESTRICT) : détachez d'abord.
    await this.db.delete(routines).where(this.mine(id));
  }

  async mergeSkip(routineId: Id, previousDueAt: number, skip: RoutineSkip): Promise<void> {
    await this.db
      .update(routineSkips)
      .set({ dueAt: new Date(skip.dueAt), missedCount: skip.missedCount })
      .where(
        and(
          eq(routineSkips.companyId, this.companyId),
          eq(routineSkips.routineId, routineId),
          eq(routineSkips.dueAt, new Date(previousDueAt)),
        ),
      );
  }

  async recordSkip(routineId: Id, skip: RoutineSkip): Promise<void> {
    // La clé étrangère composite refuse la routine d'une autre entreprise.
    await this.db
      .insert(routineSkips)
      .values({
        companyId: this.companyId,
        routineId,
        dueAt: new Date(skip.dueAt),
        reason: skip.reason,
        missedCount: skip.missedCount,
      })
      .onConflictDoNothing();
  }

  async latestSkip(routineId: Id): Promise<RoutineSkip | null> {
    return (await this.listSkips(routineId, 1))[0] ?? null;
  }

  async listSkips(routineId: Id, limit: number): Promise<RoutineSkip[]> {
    const rows = await this.db
      .select()
      .from(routineSkips)
      .where(and(eq(routineSkips.companyId, this.companyId), eq(routineSkips.routineId, routineId)))
      .orderBy(desc(routineSkips.dueAt))
      .limit(limit);
    return rows.map(toRoutineSkip);
  }
}

export class DrizzleDeliverableRepository implements DeliverableRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  async saveAll(items: readonly TaskDeliverable[]): Promise<void> {
    for (const item of items) {
      const { title, bytes, origin, kind, agentId, officeId, workingDirectory, createdAt } =
        fromDeliverable(item);
      const written = await this.db
        .insert(deliverables)
        .values({ ...fromDeliverable(item), companyId: this.companyId })
        .onConflictDoUpdate({
          target: [deliverables.taskId, deliverables.path],
          // Une nouvelle tentative remplace tout, sauf l'identifiant : l'aperçu lit le bon projet.
          set: { title, bytes, origin, kind, agentId, officeId, workingDirectory, createdAt },
          // Jamais sur la ligne d'une autre entreprise (la clé d'unicité ne contient pas l'entreprise).
          setWhere: eq(deliverables.companyId, this.companyId),
        })
        .returning({ id: deliverables.id });
      assertWritten(written, "livrable", item.id);
    }
  }

  async moveToOffice(fromOfficeId: Id, toOfficeId: Id): Promise<void> {
    await this.db
      .update(deliverables)
      .set({ officeId: toOfficeId })
      .where(
        and(eq(deliverables.companyId, this.companyId), eq(deliverables.officeId, fromOfficeId)),
      );
  }

  async list(query: DeliverableQuery): Promise<TaskDeliverable[]> {
    const conditions: SQL[] = [eq(deliverables.companyId, this.companyId)];
    if (query.officeId !== undefined) conditions.push(eq(deliverables.officeId, query.officeId));
    if (query.agentId !== undefined) conditions.push(eq(deliverables.agentId, query.agentId));
    if (query.taskId !== undefined) conditions.push(eq(deliverables.taskId, query.taskId));
    if (query.kind !== undefined) conditions.push(eq(deliverables.kind, query.kind));
    if (query.text !== undefined) {
      const pattern = likeContains(query.text);
      const matching = or(ilike(deliverables.title, pattern), ilike(deliverables.path, pattern));
      if (matching) conditions.push(matching);
    }
    const rows = await this.db
      .select()
      .from(deliverables)
      .where(and(...conditions))
      .orderBy(desc(deliverables.createdAt), desc(deliverables.id))
      .limit(query.limit)
      .offset(query.offset ?? 0);
    return rows.map(toDeliverable);
  }
}

export class DrizzleConversationRepository implements ConversationRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  /** Une ligne n'est visible que dans son entreprise : l'identifiant d'une autre est introuvable. */
  private mine(id: Id): SQL | undefined {
    return and(eq(conversations.id, id), eq(conversations.companyId, this.companyId));
  }

  private active(): SQL | undefined {
    return and(eq(conversations.companyId, this.companyId), isNull(conversations.endedAt));
  }

  async get(id: Id): Promise<Conversation | null> {
    const [row] = await this.db.select().from(conversations).where(this.mine(id));
    return row ? toConversation(row) : null;
  }

  async getForUpdate(id: Id): Promise<Conversation | null> {
    const [row] = await this.db.select().from(conversations).where(this.mine(id)).for("update");
    return row ? toConversation(row) : null;
  }

  async getActive(): Promise<Conversation | null> {
    const [row] = await this.db.select().from(conversations).where(this.active());
    return row ? toConversation(row) : null;
  }

  async getActiveForUpdate(): Promise<Conversation | null> {
    const [row] = await this.db.select().from(conversations).where(this.active()).for("update");
    return row ? toConversation(row) : null;
  }

  async lockActivation(): Promise<void> {
    await lockForCompany(this.db, "conversation-activation", this.companyId);
  }

  async save(conversation: Conversation): Promise<void> {
    const row = { ...fromConversation(conversation), companyId: this.companyId };
    const written = await this.db
      .insert(conversations)
      .values(row)
      .onConflictDoUpdate({
        target: conversations.id,
        set: withoutIdentity(row),
        setWhere: eq(conversations.companyId, this.companyId),
      })
      .returning({ id: conversations.id });
    assertWritten(written, "conversation", conversation.id);
  }
}

export class DrizzleConversationMessageRepository implements ConversationMessageRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  private mine(id: Id): SQL | undefined {
    return and(eq(conversationMessages.id, id), eq(conversationMessages.companyId, this.companyId));
  }

  async get(id: Id): Promise<ConversationMessage | null> {
    const [row] = await this.db.select().from(conversationMessages).where(this.mine(id));
    return row ? toConversationMessage(row) : null;
  }

  async getForUpdate(id: Id): Promise<ConversationMessage | null> {
    const [row] = await this.db
      .select()
      .from(conversationMessages)
      .where(this.mine(id))
      .for("update");
    return row ? toConversationMessage(row) : null;
  }

  async save(message: ConversationMessage): Promise<void> {
    const row = { ...fromConversationMessage(message), companyId: this.companyId };
    const written = await this.db
      .insert(conversationMessages)
      .values(row)
      .onConflictDoUpdate({
        target: conversationMessages.id,
        set: withoutIdentity(row),
        setWhere: eq(conversationMessages.companyId, this.companyId),
      })
      .returning({ id: conversationMessages.id });
    assertWritten(written, "message", message.id);
  }

  async listBefore(
    conversationId: Id,
    query: { before?: number; limit: number },
  ): Promise<ConversationMessage[]> {
    const conditions: SQL[] = [
      eq(conversationMessages.companyId, this.companyId),
      eq(conversationMessages.conversationId, conversationId),
    ];
    if (query.before !== undefined) conditions.push(lt(conversationMessages.seq, query.before));
    const rows = await this.db
      .select()
      .from(conversationMessages)
      .where(and(...conditions))
      .orderBy(desc(conversationMessages.seq))
      .limit(query.limit);
    return rows.map(toConversationMessage);
  }

  async listAfter(conversationId: Id, afterSeq: number): Promise<ConversationMessage[]> {
    const rows = await this.db
      .select()
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.companyId, this.companyId),
          eq(conversationMessages.conversationId, conversationId),
          gt(conversationMessages.seq, afterSeq),
        ),
      )
      .orderBy(asc(conversationMessages.seq));
    return rows.map(toConversationMessage);
  }

  async findByRequestId(
    conversationId: Id,
    requestId: string,
  ): Promise<ConversationMessage | null> {
    const [row] = await this.db
      .select()
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.companyId, this.companyId),
          eq(conversationMessages.conversationId, conversationId),
          eq(conversationMessages.requestId, requestId),
        ),
      );
    return row ? toConversationMessage(row) : null;
  }

  async countCeoAfter(conversationId: Id, afterSeq: number): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.companyId, this.companyId),
          eq(conversationMessages.conversationId, conversationId),
          eq(conversationMessages.author, "ceo"),
          gt(conversationMessages.seq, afterSeq),
        ),
      );
    return row?.total ?? 0;
  }
}

export class DrizzleActivityLogRepository implements ActivityLogRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  async append(entry: ActivityEntry): Promise<void> {
    await this.db
      .insert(activityEntries)
      .values({ ...fromActivityEntry(entry), companyId: this.companyId });
  }

  async list(query: {
    officeId?: Id;
    agentId?: Id;
    taskId?: Id;
    before?: Id;
    limit: number;
  }): Promise<ActivityEntry[]> {
    const conditions: SQL[] = [eq(activityEntries.companyId, this.companyId)];
    if (query.officeId !== undefined) conditions.push(eq(activityEntries.officeId, query.officeId));
    if (query.agentId !== undefined) conditions.push(eq(activityEntries.agentId, query.agentId));
    if (query.taskId !== undefined) conditions.push(eq(activityEntries.taskId, query.taskId));
    if (query.before !== undefined) {
      const [cursor] = await this.db
        .select({ at: activityEntries.at, id: activityEntries.id })
        .from(activityEntries)
        .where(
          and(eq(activityEntries.id, query.before), eq(activityEntries.companyId, this.companyId)),
        );
      if (!cursor) return [];
      // Strictement plus ancienne dans l'ordre (at, id) décroissant.
      const older = or(
        lt(activityEntries.at, cursor.at),
        and(eq(activityEntries.at, cursor.at), lt(activityEntries.id, cursor.id)),
      );
      if (older) conditions.push(older);
    }
    const rows = await this.db
      .select()
      .from(activityEntries)
      .where(and(...conditions))
      .orderBy(desc(activityEntries.at), desc(activityEntries.id))
      .limit(query.limit);
    return rows.map(toActivityEntry);
  }
}

/** Limite d'agents de l'entreprise courante, sans exposer le reste de l'entreprise (#409). */
export class DrizzleAgentLimitReader implements AgentLimitReader {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  async get(): Promise<number> {
    const [row] = await this.db
      .select({ value: companies.maxConcurrentAgents })
      .from(companies)
      .where(eq(companies.id, this.companyId));
    return row?.value ?? DEFAULT_AGENT_LIMIT;
  }
}

export class DrizzleCompanyRepository implements CompanyRepository {
  constructor(private readonly db: Database) {}

  async get(id: Id): Promise<Company | null> {
    const [row] = await this.db.select().from(companies).where(eq(companies.id, id));
    return row ? toCompany(row) : null;
  }

  /** `NO KEY UPDATE` : ne bloque pas les écritures qui référencent l'entreprise (clés étrangères). */
  async getForUpdate(id: Id): Promise<Company | null> {
    const [row] = await this.db
      .select()
      .from(companies)
      .where(eq(companies.id, id))
      .for("no key update");
    return row ? toCompany(row) : null;
  }

  async findByOwner(userId: string): Promise<Company | null> {
    const [row] = await this.db.select().from(companies).where(eq(companies.ownerUserId, userId));
    return row ? toCompany(row) : null;
  }

  async count(): Promise<number> {
    const [row] = await this.db.select({ value: count() }).from(companies);
    return row?.value ?? 0;
  }

  async findUnowned(): Promise<Company | null> {
    const [row] = await this.db.select().from(companies).where(isNull(companies.ownerUserId));
    return row ? toCompany(row) : null;
  }

  /** Verrou consultatif global : la résolution d'un compte lit « le premier » et « l'unique ». */
  async lockResolution(): Promise<void> {
    await this.db.execute(
      sql`select pg_advisory_xact_lock(hashtext('open-space:company-resolution'))`,
    );
  }

  async save(company: Company): Promise<void> {
    const row = fromCompany(company);
    const { id: _id, createdAt: _createdAt, ...changes } = row;
    void _id;
    void _createdAt;
    await this.db
      .insert(companies)
      .values(row)
      .onConflictDoUpdate({ target: companies.id, set: changes });
  }
}

export class DrizzleAgentConversationRepository implements AgentConversationRepository {
  constructor(
    private readonly db: Database,
    private readonly companyId: Id,
  ) {}

  private mine(id: Id): SQL | undefined {
    return and(eq(agentConversations.id, id), eq(agentConversations.companyId, this.companyId));
  }

  private ofAgent(agentId: Id): SQL[] {
    return [
      eq(agentConversations.companyId, this.companyId),
      eq(agentConversations.agentId, agentId),
    ];
  }

  private active(agentId: Id): SQL | undefined {
    return and(...this.ofAgent(agentId), isNull(agentConversations.endedAt));
  }

  private ofConversation(conversationId: Id): SQL[] {
    return [
      eq(agentConversationMessages.companyId, this.companyId),
      eq(agentConversationMessages.conversationId, conversationId),
    ];
  }

  async get(id: Id): Promise<AgentConversation | null> {
    const [row] = await this.db.select().from(agentConversations).where(this.mine(id));
    return row ? toAgentConversation(row) : null;
  }

  async getForUpdate(id: Id): Promise<AgentConversation | null> {
    const [row] = await this.db
      .select()
      .from(agentConversations)
      .where(this.mine(id))
      .for("update");
    return row ? toAgentConversation(row) : null;
  }

  async getActive(agentId: Id): Promise<AgentConversation | null> {
    const [row] = await this.db.select().from(agentConversations).where(this.active(agentId));
    return row ? toAgentConversation(row) : null;
  }

  async getActiveForUpdate(agentId: Id): Promise<AgentConversation | null> {
    const [row] = await this.db
      .select()
      .from(agentConversations)
      .where(this.active(agentId))
      .for("update");
    return row ? toAgentConversation(row) : null;
  }

  async lockActivation(agentId: Id): Promise<void> {
    await lockForCompany(this.db, `agent-conversation:${agentId}`, this.companyId);
  }

  async save(conversation: AgentConversation): Promise<void> {
    const row = { ...fromAgentConversation(conversation), companyId: this.companyId };
    const written = await this.db
      .insert(agentConversations)
      .values(row)
      .onConflictDoUpdate({
        target: agentConversations.id,
        set: withoutIdentity(row),
        setWhere: eq(agentConversations.companyId, this.companyId),
      })
      .returning({ id: agentConversations.id });
    assertWritten(written, "conversation", conversation.id);
  }

  async delete(id: Id): Promise<void> {
    await this.db.delete(agentConversations).where(this.mine(id));
  }

  async list(agentId: Id, query: { before?: number; limit: number }): Promise<AgentConversation[]> {
    const conditions = this.ofAgent(agentId);
    if (query.before !== undefined) {
      conditions.push(lt(agentConversations.createdAt, new Date(query.before)));
    }
    const rows = await this.db
      .select()
      .from(agentConversations)
      .where(and(...conditions))
      .orderBy(desc(agentConversations.createdAt))
      .limit(query.limit);
    return rows.map(toAgentConversation);
  }

  async saveMessage(message: AgentMessage): Promise<void> {
    await this.db
      .insert(agentConversationMessages)
      .values({ ...fromAgentMessage(message), companyId: this.companyId });
  }

  async findReply(conversationId: Id, requestId: string): Promise<AgentMessage | null> {
    const [row] = await this.db
      .select()
      .from(agentConversationMessages)
      .where(
        and(
          ...this.ofConversation(conversationId),
          eq(agentConversationMessages.requestId, requestId),
        ),
      );
    return row ? toAgentMessage(row) : null;
  }

  async listMessagesBefore(
    conversationId: Id,
    query: { before?: number; limit: number },
  ): Promise<AgentMessage[]> {
    const conditions = this.ofConversation(conversationId);
    if (query.before !== undefined) {
      conditions.push(lt(agentConversationMessages.seq, query.before));
    }
    const rows = await this.db
      .select()
      .from(agentConversationMessages)
      .where(and(...conditions))
      .orderBy(desc(agentConversationMessages.seq))
      .limit(query.limit);
    return rows.map(toAgentMessage);
  }

  async listMessagesAfter(conversationId: Id, afterSeq: number): Promise<AgentMessage[]> {
    const rows = await this.db
      .select()
      .from(agentConversationMessages)
      .where(
        and(...this.ofConversation(conversationId), gt(agentConversationMessages.seq, afterSeq)),
      )
      .orderBy(asc(agentConversationMessages.seq));
    return rows.map(toAgentMessage);
  }
}
