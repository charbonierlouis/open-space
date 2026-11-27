import type { Id } from "@open-space/shared/domain";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  SlotTakenError,
  type ActivityLogRepository,
  type AgentRepository,
  type CustomProfileRepository,
  type OfficeRepository,
  type TaskFilter,
  type TaskRepository,
} from "../../application/ports";
import type { ActivityEntry } from "../../domain/activity";
import type { Agent } from "../../domain/agent";
import type { CustomProfile } from "../../domain/custom-profile";
import type { Office } from "../../domain/office";
import type { Task } from "../../domain/task";
import type { Database } from "./database";
import {
  fromActivityEntry,
  fromAgent,
  fromCustomProfile,
  fromOffice,
  fromTask,
  toActivityEntry,
  toAgent,
  toCustomProfile,
  toOffice,
  toTask,
} from "./mappers";
import { activityEntries, agents, customProfiles, offices, tasks } from "./schema";

/** Mise à jour d'un upsert : tout sauf l'identifiant et la date de création. */
function withoutIdentity<T extends { id: string; createdAt: Date }>(row: T) {
  const { id: _id, createdAt: _createdAt, ...changes } = row;
  void _id;
  void _createdAt;
  return changes;
}

const SLOT_UNIQUE_CONSTRAINT = "offices_slot_unique";

/**
 * Violation de la contrainte d'unicité des emplacements (SQLSTATE 23505). Drizzle enveloppe l'erreur
 * du driver (`cause`) ; PGlite et `pg` exposent tous deux `code` et `constraint`.
 */
function isSlotViolation(error: unknown): boolean {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    const { code, constraint } = current as { code?: unknown; constraint?: unknown };
    if (code === "23505" && constraint === SLOT_UNIQUE_CONSTRAINT) return true;
  }
  return false;
}

export class DrizzleOfficeRepository implements OfficeRepository {
  constructor(private readonly db: Database) {}

  async get(id: Id): Promise<Office | null> {
    const [row] = await this.db.select().from(offices).where(eq(offices.id, id));
    return row ? toOffice(row) : null;
  }

  async getForUpdate(id: Id): Promise<Office | null> {
    const [row] = await this.db.select().from(offices).where(eq(offices.id, id)).for("update");
    return row ? toOffice(row) : null;
  }

  /**
   * Verrou consultatif de transaction (`pg_advisory_xact_lock`) : libéré au commit ou rollback, sans
   * table ni migration. La clé est un hachage stable du nom de la ressource.
   */
  async lockCreation(): Promise<void> {
    await this.db.execute(
      sql`select pg_advisory_xact_lock(hashtext('open-space:office-creation'))`,
    );
  }

  async list(): Promise<Office[]> {
    const rows = await this.db
      .select()
      .from(offices)
      .orderBy(asc(offices.createdAt), asc(offices.id));
    return rows.map(toOffice);
  }

  async count(): Promise<number> {
    const [row] = await this.db.select({ value: count() }).from(offices);
    return row?.value ?? 0;
  }

  async save(office: Office): Promise<void> {
    const row = fromOffice(office);
    try {
      // SAVEPOINT : une violation d'unicité n'avorte que l'insertion, la transaction de l'appelant
      // reste utilisable (le cas d'usage traduit SlotTakenError en erreur métier et continue).
      await this.db.transaction((nested) =>
        nested
          .insert(offices)
          .values(row)
          .onConflictDoUpdate({ target: offices.id, set: withoutIdentity(row) }),
      );
    } catch (error) {
      if (isSlotViolation(error)) throw new SlotTakenError();
      throw error;
    }
  }

  async delete(id: Id): Promise<void> {
    await this.db.delete(offices).where(eq(offices.id, id));
  }
}

export class DrizzleCustomProfileRepository implements CustomProfileRepository {
  constructor(private readonly db: Database) {}

  async list(): Promise<CustomProfile[]> {
    const rows = await this.db
      .select()
      .from(customProfiles)
      .orderBy(asc(customProfiles.createdAt), asc(customProfiles.id));
    return rows.map(toCustomProfile);
  }

  async save(profile: CustomProfile): Promise<void> {
    const row = fromCustomProfile(profile);
    await this.db
      .insert(customProfiles)
      .values(row)
      .onConflictDoUpdate({ target: customProfiles.id, set: withoutIdentity(row) });
  }
}

export class DrizzleAgentRepository implements AgentRepository {
  constructor(private readonly db: Database) {}

  async get(id: Id): Promise<Agent | null> {
    const [row] = await this.db.select().from(agents).where(eq(agents.id, id));
    return row ? toAgent(row) : null;
  }

  async getForUpdate(id: Id): Promise<Agent | null> {
    const [row] = await this.db.select().from(agents).where(eq(agents.id, id)).for("update");
    return row ? toAgent(row) : null;
  }

  async list(filter?: { officeId?: Id | null }): Promise<Agent[]> {
    const where =
      filter?.officeId === undefined
        ? undefined
        : filter.officeId === null
          ? isNull(agents.officeId)
          : eq(agents.officeId, filter.officeId);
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
      .where(eq(agents.officeId, officeId));
    return row?.value ?? 0;
  }

  async save(agent: Agent): Promise<void> {
    const row = fromAgent(agent);
    await this.db
      .insert(agents)
      .values(row)
      .onConflictDoUpdate({ target: agents.id, set: withoutIdentity(row) });
  }

  async delete(id: Id): Promise<void> {
    // Les tâches de l'agent survivent : la clé étrangère (ON DELETE SET NULL) vide leur agent_id.
    await this.db.delete(agents).where(eq(agents.id, id));
  }
}

export class DrizzleTaskRepository implements TaskRepository {
  constructor(private readonly db: Database) {}

  async get(id: Id): Promise<Task | null> {
    const [row] = await this.db.select().from(tasks).where(eq(tasks.id, id));
    return row ? toTask(row) : null;
  }

  async getForUpdate(id: Id): Promise<Task | null> {
    const [row] = await this.db.select().from(tasks).where(eq(tasks.id, id)).for("update");
    return row ? toTask(row) : null;
  }

  /** Verrou consultatif de transaction, clé distincte de celui de la création de bureau. */
  async lockDispatch(): Promise<void> {
    await this.db.execute(sql`select pg_advisory_xact_lock(hashtext('open-space:task-dispatch'))`);
  }

  async list(filter?: TaskFilter): Promise<Task[]> {
    const conditions: SQL[] = [];
    if (filter?.officeId !== undefined) conditions.push(eq(tasks.officeId, filter.officeId));
    if (filter?.agentId !== undefined) conditions.push(eq(tasks.agentId, filter.agentId));
    if (filter?.status !== undefined) conditions.push(eq(tasks.status, filter.status));
    const ordered = this.db
      .select()
      .from(tasks)
      .where(and(...conditions))
      .orderBy(asc(tasks.createdAt), asc(tasks.id));
    const limited = filter?.limit === undefined ? ordered : ordered.limit(filter.limit).$dynamic();
    const rows = await (filter?.offset === undefined ? limited : limited.offset(filter.offset));
    return rows.map(toTask);
  }

  async countOpenByAgent(agentId: Id): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(tasks)
      .where(and(eq(tasks.agentId, agentId), inArray(tasks.status, ["todo", "in_progress"])));
    return row?.value ?? 0;
  }

  async countByOffice(officeId: Id): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(tasks)
      .where(eq(tasks.officeId, officeId));
    return row?.value ?? 0;
  }

  async countEngagedByOffice(officeId: Id): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(tasks)
      .where(
        and(
          eq(tasks.officeId, officeId),
          or(
            eq(tasks.status, "in_progress"),
            and(eq(tasks.status, "todo"), isNotNull(tasks.agentId)),
          ),
        ),
      );
    return row?.value ?? 0;
  }

  async save(task: Task): Promise<void> {
    const row = fromTask(task);
    await this.db
      .insert(tasks)
      .values(row)
      .onConflictDoUpdate({ target: tasks.id, set: withoutIdentity(row) });
  }

  async delete(id: Id): Promise<void> {
    await this.db.delete(tasks).where(eq(tasks.id, id));
  }
}

export class DrizzleActivityLogRepository implements ActivityLogRepository {
  constructor(private readonly db: Database) {}

  async append(entry: ActivityEntry): Promise<void> {
    await this.db.insert(activityEntries).values(fromActivityEntry(entry));
  }

  async list(query: {
    officeId?: Id;
    agentId?: Id;
    taskId?: Id;
    before?: Id;
    limit: number;
  }): Promise<ActivityEntry[]> {
    const conditions: SQL[] = [];
    if (query.officeId !== undefined) conditions.push(eq(activityEntries.officeId, query.officeId));
    if (query.agentId !== undefined) conditions.push(eq(activityEntries.agentId, query.agentId));
    if (query.taskId !== undefined) conditions.push(eq(activityEntries.taskId, query.taskId));
    if (query.before !== undefined) {
      const [cursor] = await this.db
        .select({ at: activityEntries.at, id: activityEntries.id })
        .from(activityEntries)
        .where(eq(activityEntries.id, query.before));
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
