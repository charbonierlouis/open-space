import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describeRoutineMaterializationContract } from "../../../../testing/routine-materialization-contract";
import {
  describeRoutineIsolationContract,
  describeRoutineRepositoryContract,
} from "../../../../testing/routine-repository-contract";
import {
  describeAgentLimitContract,
  describeCompanyRepositoryContract,
} from "../../../../testing/company-repository-contract";
import {
  describeConversationIsolationContract,
  describeConversationRepositoryContract,
} from "../../../../testing/conversation-repository-contract";
import { FakeClock } from "../../../../testing/fake-clock";
import { describeRateLimiterContract } from "../../../../testing/rate-limiter-contract";
import { DrizzleRateLimiter } from "./drizzle-rate-limiter";
import {
  describeCompanyIsolationContract,
  describeCrossCompanyIdCollisionContract,
  describeOrganisationRepositoryContract,
} from "../../../../testing/organisation-repository-contract";
import { EnsureLegacyCompany } from "../../application/ensure-legacy-company";
import { ResolveCompany } from "../../application/resolve-company";
import { agentFixture, officeFixture } from "../../../../testing/organisation-fixtures";
import { RecordAgentChatMessage } from "../../application/agent-conversation";
import { AcceptMessageProposal } from "../../application/accept-message-proposal";
import { RecordCeoReply } from "../../application/record-ceo-reply";
import { RecordUserMessage } from "../../application/record-user-message";
import { ApplyTaskLifecycleEvent } from "../../application/apply-task-lifecycle-event";
import { CreateTask } from "../../application/create-task";
import { DuplicateAgent } from "../../application/duplicate-agent";
import { HireAgent } from "../../application/hire-agent";
import { HireProfile } from "../../application/hire-profile";
import { ClaimTasksForDispatch } from "../../application/claim-tasks-for-dispatch";
import { CloseOffice } from "../../application/close-office";
import { ReconcileRunningTasks } from "../../application/reconcile-running-tasks";
import { OpenOffice } from "../../application/open-office";
import { SlotTakenError } from "../../application/ports";
import { UpdateAgentGroup } from "../../application/update-agent-group";
import { CreateAgentGroup } from "../../application/create-agent-group";
import { MoveAgent } from "../../application/move-agent";
import { SeedOrganisation } from "../../application/seed-organisation";
import { UpdateCompany } from "../../application/update-company";
import { UpdateOffice } from "../../application/update-office";
import type { AgentHire } from "../../domain/agent";
import { openOffice } from "../../domain/office";
import type { Result } from "../../domain/result";
import { CryptoIdGenerator } from "../system/crypto-id-generator";
import { SystemClock } from "../system/system-clock";
import {
  DrizzleCompanyUnitOfWork,
  DrizzleOrganisationStore,
  DrizzleOrganisationUnitOfWork,
} from "./drizzle-unit-of-work";
import {
  MIGRATIONS_FOLDER,
  TABLES,
  TEST_COMPANY_A,
  TEST_COMPANY_B,
  TEST_COMPANY_ID,
  insertCompany,
  resetTables,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

/**
 * Test d'intégration **opt-in** contre un vrai Postgres : seul moyen de prouver les verrous
 * `SELECT … FOR UPDATE` (PGlite sérialise les transactions). Ignoré sans `TEST_DATABASE_URL` (donc
 * en CI). La base doit être jetable : toutes les tables sont **vidées** à chaque test, et le nom de
 * la base doit contenir « test ».
 */
const url = process.env.TEST_DATABASE_URL;
if (url && !/test/i.test(new URL(url).pathname)) {
  throw new Error(
    "TEST_DATABASE_URL doit désigner une base jetable dont le nom contient « test ».",
  );
}

describe.skipIf(!url)("Drizzle/Postgres réel (opt-in : TEST_DATABASE_URL)", () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 5 });
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
  });

  afterAll(async () => {
    removeTemporaryMigrationFolders();
    await pool.end();
  });

  describe("migration 0003 sur des données existantes (#10)", () => {
    const OFFICE = "00000000-0000-4000-8000-000000000001";
    const AGENT = "00000000-0000-4000-8000-0000000000a1";
    const task = (n: number) => `00000000-0000-4000-8000-00000000010${n}`;

    it("passe en backlog les tâches à faire sans agent, sans toucher aux autres", async () => {
      // Base jetable (les migrations qualifient leurs tables `public`) : rejoue l'« avant » 0003
      // sans toucher aux tables des autres tests ; son nom contient « test » comme la base mère.
      const name = `${new URL(url!).pathname.slice(1)}_migration_0003`;
      await pool.query(`DROP DATABASE IF EXISTS ${name}`);
      await pool.query(`CREATE DATABASE ${name}`);
      const databaseUrl = new URL(url!);
      databaseUrl.pathname = `/${name}`;
      const scoped = new Pool({ connectionString: databaseUrl.toString(), max: 1 });
      try {
        const db = drizzle(scoped);
        await migrate(db, { migrationsFolder: migrationsFolderUpTo(3) });
        await scoped.query(
          `INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
           VALUES ('${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
        );
        await scoped.query(
          `INSERT INTO agents (id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
           VALUES ('${AGENT}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '{"color":"#112233"}', '${OFFICE}', now(), now())`,
        );
        await scoped.query(
          `INSERT INTO tasks (id, title, description, status, office_id, agent_id, result, result_truncated, created_at, updated_at) VALUES
           ('${task(1)}', 'sans agent', '', 'todo', '${OFFICE}', NULL, NULL, false, now(), now()),
           ('${task(2)}', 'avec agent', '', 'todo', '${OFFICE}', '${AGENT}', NULL, false, now(), now()),
           ('${task(3)}', 'relue sans agent', '', 'review', '${OFFICE}', NULL, 'r', false, now(), now())`,
        );
        await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
        const { rows } = await scoped.query(
          "SELECT title, status, agent_id, feedback, reviewed_result, reviewed_result_truncated FROM tasks ORDER BY id",
        );
        expect(rows).toEqual([
          {
            title: "sans agent",
            status: "backlog",
            agent_id: null,
            feedback: null,
            reviewed_result: null,
            reviewed_result_truncated: false,
          },
          {
            title: "avec agent",
            status: "todo",
            agent_id: AGENT,
            feedback: null,
            reviewed_result: null,
            reviewed_result_truncated: false,
          },
          {
            title: "relue sans agent",
            status: "review",
            agent_id: null,
            feedback: null,
            reviewed_result: null,
            reviewed_result_truncated: false,
          },
        ]);
      } finally {
        await scoped.end();
        await pool.query(`DROP DATABASE IF EXISTS ${name}`);
      }
    });
  });

  describe("migrations 0006 et 0007 sur des données existantes (#123)", () => {
    const COMPANY = "00000000-0000-4000-8000-0000000000c1";
    const OTHER = "00000000-0000-4000-8000-0000000000c2";
    const OFFICE = "00000000-0000-4000-8000-000000000001";
    const AGENT = "00000000-0000-4000-8000-0000000000a1";
    const TASK = "00000000-0000-4000-8000-000000000102";

    async function withScopedDatabase(
      suffix: string,
      body: (scoped: Pool, db: ReturnType<typeof drizzle>) => Promise<void>,
    ) {
      const name = `${new URL(url!).pathname.slice(1)}_${suffix}`;
      await pool.query(`DROP DATABASE IF EXISTS ${name}`);
      await pool.query(`CREATE DATABASE ${name}`);
      const databaseUrl = new URL(url!);
      databaseUrl.pathname = `/${name}`;
      const scoped = new Pool({ connectionString: databaseUrl.toString(), max: 1 });
      try {
        const db = drizzle(scoped);
        await migrate(db, { migrationsFolder: migrationsFolderUpTo(6) });
        await scoped.query(
          `INSERT INTO companies (id, name, owner_user_id, claimed_legacy, created_at, updated_at)
           VALUES ('${COMPANY}', 'E', 'u1', false, now(), now()), ('${OTHER}', 'F', 'u2', false, now(), now())`,
        );
        await scoped.query(
          `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
           VALUES ('${COMPANY}', '${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
        );
        await scoped.query(
          `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
           VALUES ('${COMPANY}', '${AGENT}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '{"color":"#112233"}', '${OFFICE}', now(), now())`,
        );
        await body(scoped, db);
      } finally {
        await scoped.end();
        await pool.query(`DROP DATABASE IF EXISTS ${name}`);
      }
    }

    const insertTask = (scoped: Pool, company: string) =>
      scoped.query(
        `INSERT INTO tasks (company_id, id, title, description, status, office_id, agent_id, result_truncated, created_at, updated_at)
         VALUES ('${company}', '${TASK}', 'T', '', 'todo', '${OFFICE}', NULL, false, now(), now())`,
      );

    it("conserve les données cohérentes, pose les clés composites et crée la table du limiteur", async () => {
      await withScopedDatabase("migration_0006_ok", async (scoped, db) => {
        await insertTask(scoped, COMPANY);
        await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
        expect((await scoped.query("SELECT id FROM tasks")).rows).toEqual([{ id: TASK }]);
        expect((await scoped.query("SELECT id FROM agents WHERE kind = 'hired'")).rows).toEqual([
          { id: AGENT },
        ]);
        await expect(
          scoped.query(`UPDATE agents SET company_id = '${OTHER}' WHERE id = '${AGENT}'`),
        ).rejects.toThrow(/_fk/);
        expect(
          (await scoped.query("SELECT count(*)::int AS n FROM rate_limit_windows")).rows,
        ).toEqual([{ n: 0 }]);
      });
    });

    it("migration 0008 : un bureau du CEO et un CEO par entreprise existante, sans collision d'emplacement (#87)", async () => {
      await withScopedDatabase("migration_0008_ceo", async (scoped, db) => {
        await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
        const offices = await scoped.query(
          "SELECT company_id, slot_x, slot_y FROM offices WHERE kind = 'ceo' ORDER BY company_id",
        );
        expect(offices.rows).toEqual([
          { company_id: COMPANY, slot_x: 0, slot_y: -1 },
          { company_id: OTHER, slot_x: 0, slot_y: 0 },
        ]);
        const ceos = await scoped.query(
          `SELECT a.company_id FROM agents a JOIN offices o ON o.id = a.office_id AND o.company_id = a.company_id
            WHERE a.kind = 'ceo' AND o.kind = 'ceo' ORDER BY a.company_id`,
        );
        expect(ceos.rows).toEqual([{ company_id: COMPANY }, { company_id: OTHER }]);
        await expect(
          scoped.query(
            `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at, kind)
             VALUES ('${COMPANY}', '00000000-0000-4000-8000-000000000009', 'X', '', 6, 9, 9, 'carpet', now(), now(), 'ceo')`,
          ),
        ).rejects.toThrow(/offices_single_ceo/);
      });
    });

    it("migration 0008 : étage plein, la migration échoue (RAISE EXCEPTION) et rien n'est modifié (#87)", async () => {
      await withScopedDatabase("migration_0008_plein", async (scoped, db) => {
        await scoped.query(
          `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
           SELECT '${COMPANY}', gen_random_uuid(), 'P' || x || '_' || y, 'p', 3, x, y, 'gaming', now(), now()
           FROM generate_series(-50, 50) AS x, generate_series(-50, 50) AS y WHERE NOT (x = 0 AND y = 0)`,
        );
        await expect(migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })).rejects.toThrow();
        await expect(scoped.query("SELECT kind FROM offices")).rejects.toThrow(/kind/);
        expect((await scoped.query("SELECT count(*)::int AS n FROM offices")).rows).toEqual([
          { n: 10_201 },
        ]);
        expect((await scoped.query("SELECT count(*)::int AS n FROM agents")).rows).toEqual([
          { n: 1 },
        ]);
      });
    });

    it("s'arrête sans rien modifier si une ligne croise deux entreprises", async () => {
      await withScopedDatabase("migration_0006_croise", async (scoped, db) => {
        await insertTask(scoped, OTHER);
        await expect(migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })).rejects.toThrow();
        expect((await scoped.query("SELECT id, company_id FROM tasks")).rows).toEqual([
          { id: TASK, company_id: OTHER },
        ]);
        const { rows } = await scoped.query(
          "SELECT conname FROM pg_constraint WHERE conname = 'tasks_company_office_fk'",
        );
        expect(rows).toEqual([]);
      });
    });
  });

  describe("clés étrangères composites par entreprise (#123)", () => {
    it("Postgres refuse un agent rangé dans le bureau d'une autre entreprise", async () => {
      await resetTables(pool);
      await insertCompany(pool, TEST_COMPANY_A);
      const officeB = "00000000-0000-4000-8000-0000000000b0";
      await pool.query(
        `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
         VALUES ('${TEST_COMPANY_ID}', '${officeB}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
      );
      await expect(
        pool.query(
          `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
           VALUES ('${TEST_COMPANY_A}', '00000000-0000-4000-8000-0000000000a1', 'Ada', 'Dev', '', '{}', 'ask_always', '', '{"color":"#112233"}', '${officeB}', now(), now())`,
        ),
      ).rejects.toThrow(/agents_company_office_fk/);
    });
  });

  describeOrganisationRepositoryContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    return new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID);
  });

  describeRoutineRepositoryContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    return new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID);
  });

  describeConversationRepositoryContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    return new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID);
  });

  describeConversationIsolationContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    await insertCompany(pool, TEST_COMPANY_A);
    await insertCompany(pool, TEST_COMPANY_B);
    return {
      store: new DrizzleOrganisationStore(drizzle(pool)),
      companyA: TEST_COMPANY_A,
      companyB: TEST_COMPANY_B,
    };
  });

  describe("discussion avec le CEO : concurrence (#126)", () => {
    const ROUNDS = 10;
    const OFFICE = "00000000-0000-4000-8000-000000000001";
    const AGENT = "00000000-0000-4000-8000-0000000000a1";
    const PROPOSAL = {
      title: "Page FAQ",
      description: null,
      officeId: OFFICE,
      agentId: AGENT,
      reason: "Ada connaît le site.",
    };

    it("deux acceptations simultanées de la même proposition ne créent qu'une tâche", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await resetTables(pool);
        const uow = new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID);
        const ids = new CryptoIdGenerator();
        const clock = new SystemClock();
        await pool.query(
          `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
           VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'Web', 'web', 3, 0, 0, 'light_wood', now(), now())`,
        );
        await pool.query(
          `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, office_id, appearance, created_at, updated_at)
           VALUES ('${TEST_COMPANY_ID}', '${AGENT}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '${OFFICE}', '{"color":"#112233"}', now(), now())`,
        );
        const sent = await new RecordUserMessage(uow, ids, clock).execute({ content: "Une FAQ" });
        if (!sent.ok) throw new Error(sent.error.message);
        const reply = await new RecordCeoReply(uow, ids, clock).execute({
          conversationId: sent.value.conversation.id,
          requestId: "req-1",
          content: "Je propose.",
          proposal: PROPOSAL,
        });
        if (!reply.ok) throw new Error(reply.error.message);
        const accept = new AcceptMessageProposal(uow, ids, clock);
        const results = await Promise.all(
          [1, 2, 3].map(() => accept.execute({ messageId: reply.value.message.id })),
        );
        expect(results.every((result) => result.ok)).toBe(true);
        const { rows } = await pool.query("SELECT count(*)::int AS n FROM tasks");
        expect(rows[0]).toEqual({ n: 1 });
      }
    });

    it("deux acceptations simultanées d'une proposition de routine ne créent qu'une routine", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await resetTables(pool);
        const uow = new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID);
        const ids = new CryptoIdGenerator();
        const clock = new SystemClock();
        await pool.query(
          `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
           VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'Web', 'web', 3, 0, 0, 'light_wood', now(), now())`,
        );
        await pool.query(
          `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, office_id, appearance, created_at, updated_at)
           VALUES ('${TEST_COMPANY_ID}', '${AGENT}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '${OFFICE}', '{"color":"#112233"}', now(), now())`,
        );
        const sent = await new RecordUserMessage(uow, ids, clock).execute({
          content: "Un rapport ?",
        });
        if (!sent.ok) throw new Error(sent.error.message);
        const reply = await new RecordCeoReply(uow, ids, clock).execute({
          conversationId: sent.value.conversation.id,
          requestId: "req-1",
          content: "",
          proposal: {
            kind: "routine",
            title: "Rapport du matin",
            officeId: OFFICE,
            agentId: AGENT,
            schedule: { kind: "daily", time: { hour: 8, minute: 30 } },
            timeZone: "Europe/Paris",
            reason: "Ada suit les ventes.",
          },
        });
        if (!reply.ok) throw new Error(reply.error.message);
        const accept = new AcceptMessageProposal(uow, ids, clock);
        const results = await Promise.all(
          [1, 2, 3].map(() => accept.execute({ messageId: reply.value.message.id })),
        );
        expect(results.every((result) => result.ok)).toBe(true);
        const { rows } = await pool.query(
          "SELECT count(*)::int AS n, min(ends_at) AS ends_at, min(missed_policy) AS missed_policy, bool_and(next_due_at IS NOT NULL) AS due FROM routines",
        );
        expect(rows[0]).toEqual({ n: 1, ends_at: null, missed_policy: "run_once", due: true });
        const decided = await pool.query(
          "SELECT proposal FROM conversation_messages WHERE author = 'ceo'",
        );
        expect(decided.rows[0].proposal.decision.status).toBe("accepted");
      }
    });

    /** Un bureau de trois places, ses occupants et une proposition de recrutement en attente. */
    const recruitmentProposed = async (occupants: readonly string[]) => {
      await resetTables(pool);
      const uow = new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID);
      const deps = [uow, new CryptoIdGenerator(), new SystemClock()] as const;
      await pool.query(
        `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
         VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'Web', 'web', 3, 0, 0, 'light_wood', now(), now())`,
      );
      for (const occupant of occupants) {
        await pool.query(
          `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, office_id, appearance, created_at, updated_at)
           VALUES ('${TEST_COMPANY_ID}', '${occupant}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '${OFFICE}', '{"color":"#112233"}', now(), now())`,
        );
      }
      const sent = await new RecordUserMessage(...deps).execute({ content: "Qui recruter ?" });
      if (!sent.ok) throw new Error(sent.error.message);
      const reply = await new RecordCeoReply(...deps).execute({
        conversationId: sent.value.conversation.id,
        requestId: "req-1",
        content: "",
        proposal: {
          kind: "recruitment",
          profileId: "reviewer",
          officeId: OFFICE,
          reason: "Personne ne relit.",
        },
      });
      if (!reply.ok) throw new Error(reply.error.message);
      return {
        deps,
        messageId: reply.value.message.id,
        accept: new AcceptMessageProposal(...deps),
      };
    };
    const recruitmentState = async () =>
      (
        await pool.query(
          `SELECT (SELECT count(*)::int FROM agents) AS agents,
                  (SELECT count(*)::int FROM activity_entries WHERE kind = 'agent.hired') AS hired,
                  (SELECT proposal->'decision'->>'status' FROM conversation_messages WHERE author = 'ceo') AS status`,
        )
      ).rows[0];

    it("acceptations simultanées d'un recrutement : un seul agent, une seule activité", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const { accept, messageId } = await recruitmentProposed([AGENT]);
        const results = await Promise.all([1, 2, 3].map(() => accept.execute({ messageId })));
        const ids = results.map((r) => (r.ok && "agent" in r.value ? r.value.agent?.id : "échec"));
        expect(new Set(ids).size).toBe(1);
        expect(ids[0]).not.toBe("échec");
        expect(await recruitmentState()).toEqual({ agents: 2, hired: 1, status: "accepted" });
      }
    });

    it("dernière place prise par une embauche simultanée : jamais de dépassement, la carte reste cohérente", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const { accept, messageId, deps } = await recruitmentProposed([
          AGENT,
          "00000000-0000-4000-8000-0000000000a2",
        ]);
        const [accepted, hired] = await Promise.all([
          accept.execute({ messageId }),
          new HireProfile(...deps).execute({ profileId: "frontend-developer", officeId: OFFICE }),
        ]);
        expect([accepted.ok, hired.ok].filter(Boolean)).toHaveLength(1);
        if (!accepted.ok) expect(accepted.error.code).toBe("office_full");
        expect(await recruitmentState()).toEqual({
          agents: 3,
          hired: 1,
          status: accepted.ok ? "accepted" : "pending",
        });
      }
    });

    it("deux premiers messages simultanés n'ouvrent qu'une conversation", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await resetTables(pool);
        const uow = new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID);
        const record = new RecordUserMessage(uow, new CryptoIdGenerator(), new SystemClock());
        const results = await Promise.all([
          record.execute({ content: "A" }),
          record.execute({ content: "B" }),
        ]);
        expect(results.every((result) => result.ok)).toBe(true);
        const { rows } = await pool.query(
          "SELECT (SELECT count(*)::int FROM conversations) AS conversations, (SELECT count(DISTINCT seq)::int FROM conversation_messages) AS seqs",
        );
        expect(rows[0]).toEqual({ conversations: 1, seqs: 2 });
      }
    });
  });

  describe("conversations avec un agent (#403)", () => {
    const HIRE = { agentId: "00000000-0000-4000-8000-0000000000a9" };
    const ROUNDS = 5;

    it("une seule conversation ouverte malgré deux créations simultanées, effacée au renvoi", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await resetTables(pool);
        const uow = new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID);
        const office = officeFixture({ id: "00000000-0000-4000-8000-0000000000f9" });
        await uow.run(async (tx) => {
          await tx.offices.save(office);
          await tx.agents.save(agentFixture({ id: HIRE.agentId, officeId: office.id }));
        });
        const record = new RecordAgentChatMessage(uow, new CryptoIdGenerator(), new SystemClock());
        const results = await Promise.all([
          record.execute({ ...HIRE, content: "A" }),
          record.execute({ ...HIRE, content: "B" }),
        ]);
        expect(results.every((result) => result.ok)).toBe(true);
        const count = async () =>
          (
            await pool.query(
              "SELECT (SELECT count(*)::int FROM agent_conversations) AS conversations, (SELECT count(*)::int FROM agent_conversation_messages) AS messages",
            )
          ).rows[0];
        expect(await count()).toEqual({ conversations: 1, messages: 2 });
        await uow.run((tx) => tx.agents.delete(HIRE.agentId));
        expect(await count()).toEqual({ conversations: 0, messages: 0 });
      }
    });
  });

  describeRoutineMaterializationContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    return {
      uow: new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID),
      ids: new CryptoIdGenerator(),
    };
  });

  describeRoutineIsolationContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    await insertCompany(pool, TEST_COMPANY_A);
    await insertCompany(pool, TEST_COMPANY_B);
    return {
      store: new DrizzleOrganisationStore(drizzle(pool)),
      companyA: TEST_COMPANY_A,
      companyB: TEST_COMPANY_B,
    };
  });

  describeRateLimiterContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    const clock = new FakeClock(125_000);
    return {
      limiter: new DrizzleRateLimiter(drizzle(pool), clock),
      clock,
      windowCount: async () =>
        Number((await pool.query("SELECT count(*) FROM rate_limit_windows")).rows[0].count),
    };
  });

  describeCompanyRepositoryContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    return new DrizzleCompanyUnitOfWork(drizzle(pool));
  });

  describeAgentLimitContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    return {
      companies: new DrizzleCompanyUnitOfWork(drizzle(pool)),
      store: new DrizzleOrganisationStore(drizzle(pool)),
    };
  });

  describeCompanyIsolationContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    await insertCompany(pool, TEST_COMPANY_A);
    await insertCompany(pool, TEST_COMPANY_B);
    return {
      store: new DrizzleOrganisationStore(drizzle(pool)),
      companyA: TEST_COMPANY_A,
      companyB: TEST_COMPANY_B,
    };
  });

  describeCrossCompanyIdCollisionContract("Drizzle/Postgres réel", async () => {
    await resetTables(pool);
    await insertCompany(pool, TEST_COMPANY_A);
    await insertCompany(pool, TEST_COMPANY_B);
    return {
      store: new DrizzleOrganisationStore(drizzle(pool)),
      companyA: TEST_COMPANY_A,
      companyB: TEST_COMPANY_B,
    };
  });

  describe("entreprises : concurrence (#76)", () => {
    const ROUNDS = 10;

    it("deux premières connexions simultanées : l'entreprise héritée n'est rattachée qu'une fois", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await pool.query(`TRUNCATE ${TABLES.join(", ")}`);
        const companies = new DrizzleCompanyUnitOfWork(drizzle(pool));
        const ids = new CryptoIdGenerator();
        const clock = new SystemClock();
        await new EnsureLegacyCompany(companies, ids, clock).execute();
        const resolve = new ResolveCompany(companies, ids, clock, { mayClaimLegacy: true });
        const results = await Promise.all(
          ["user-a", "user-b", "user-c"].map((userId) => resolve.execute({ userId })),
        );
        const outcomes = results.map((r) => (r.ok ? r.value.outcome : "erreur")).sort();
        expect(outcomes).toEqual(["claimed_legacy", "created", "created"]);
        const { rows } = await pool.query(
          "SELECT count(*)::int AS n, count(*) FILTER (WHERE claimed_legacy)::int AS legacy FROM companies",
        );
        expect(rows[0]).toEqual({ n: 3, legacy: 1 });
      }
    });

    it("deux premières connexions simultanées du même compte : une seule entreprise", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await pool.query(`TRUNCATE ${TABLES.join(", ")}`);
        const resolve = new ResolveCompany(
          new DrizzleCompanyUnitOfWork(drizzle(pool)),
          new CryptoIdGenerator(),
          new SystemClock(),
          { mayClaimLegacy: true },
        );
        const [a, b] = await Promise.all([
          resolve.execute({ userId: "user-a" }),
          resolve.execute({ userId: "user-a" }),
        ]);
        expect(a.ok && b.ok && a.value.company.id === b.value.company.id).toBe(true);
        const { rows } = await pool.query("SELECT count(*)::int AS n FROM companies");
        expect(rows[0]).toEqual({ n: 1 });
      }
    });

    it("les verrous de création et de répartition sont propres à l'entreprise", async () => {
      await resetTables(pool);
      await insertCompany(pool, TEST_COMPANY_A);
      await insertCompany(pool, TEST_COMPANY_B);
      const store = new DrizzleOrganisationStore(drizzle(pool));
      let releaseA!: () => void;
      const holdA = new Promise<void>((resolve) => {
        releaseA = resolve;
      });
      let aLocked!: () => void;
      const aHasLocks = new Promise<void>((resolve) => {
        aLocked = resolve;
      });
      const a = store.forCompany(TEST_COMPANY_A).run(async (tx) => {
        await tx.offices.lockCreation();
        await tx.tasks.lockDispatch();
        aLocked();
        await holdA;
      });
      await aHasLocks;
      // B n'attend pas A (sinon ce test ne se terminerait pas) ...
      await store.forCompany(TEST_COMPANY_B).run(async (tx) => {
        await tx.offices.lockCreation();
        await tx.tasks.lockDispatch();
      });
      // ... alors qu'une seconde transaction de A attend la première.
      const events: string[] = [];
      const a2 = store
        .forCompany(TEST_COMPANY_A)
        .run((tx) => tx.offices.lockCreation())
        .then(() => events.push("a2"));
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(events).toEqual([]);
      releaseA();
      await Promise.all([a, a2]);
      expect(events).toEqual(["a2"]);
    });
  });

  describe("concurrence : les vrais cas d'usage en parallèle (verrous FOR UPDATE)", () => {
    const ROUNDS = 5;
    const draft: AgentHire = {
      name: "Ada",
      role: "Développeuse",
      systemPrompt: "",
      capabilities: ["read"],
      model: "",
      appearance: { color: "#112233" },
    };

    const setup = async () => {
      await resetTables(pool);
      const uow = new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID);
      const deps = [uow, new CryptoIdGenerator(), new SystemClock()] as const;
      const hire = new HireAgent(...deps);
      const open = async (seats: number, filled: number) => {
        const opened = await new OpenOffice(...deps).execute({
          name: "Bureau",
          workingDirectory: "dossier",
          seats,
        });
        if (!opened.ok) throw new Error(opened.error.message);
        const officeId = opened.value.id;
        for (let i = 0; i < filled; i += 1) {
          const hired = await hire.execute({ ...draft, officeId });
          expect(hired.ok).toBe(true);
        }
        return officeId;
      };
      const headcount = async (officeId: string) =>
        Number(
          (await pool.query("SELECT count(*) FROM agents WHERE office_id = $1", [officeId])).rows[0]
            .count,
        );
      const seats = async (officeId: string) =>
        Number(
          (await pool.query("SELECT seats FROM offices WHERE id = $1", [officeId])).rows[0].seats,
        );
      const workingDirectory = async (officeId: string) =>
        String(
          (await pool.query("SELECT working_directory FROM offices WHERE id = $1", [officeId]))
            .rows[0].working_directory,
        );
      return {
        deps,
        workingDirectory,
        hire,
        move: new MoveAgent(...deps),
        update: new UpdateOffice(...deps),
        open,
        headcount,
        seats,
      };
    };

    const codes = (results: Result<unknown, { code: string }>[]) =>
      results.map((r) => (r.ok ? "ok" : r.error.code)).sort();

    it("deux HireAgent sur la dernière place : un seul passe, l'autre reçoit office_full", async () => {
      const { hire, open, headcount } = await setup();
      for (let round = 0; round < ROUNDS; round += 1) {
        const officeId = await open(3, 2);
        const results = await Promise.all([
          hire.execute({ ...draft, officeId }),
          hire.execute({ ...draft, officeId }),
        ]);
        expect(codes(results)).toEqual(["office_full", "ok"]);
        expect(await headcount(officeId)).toBe(3);
      }
    });

    it("deux DuplicateAgent du même nom dans deux bureaux : un seul passe (#444)", async () => {
      const { hire, open, deps } = await setup();
      const duplicate = new DuplicateAgent(...deps);
      for (let round = 0; round < ROUNDS; round += 1) {
        const first = await open(3, 0);
        const second = await open(3, 0);
        const hired = await hire.execute({ ...draft, officeId: first, profileId: `p-${round}` });
        if (!hired.ok) throw new Error(hired.error.message);
        const copy = (officeId: string) =>
          duplicate.execute({
            sourceId: hired.value.id,
            officeId,
            name: `Copie ${round}`,
            color: "#3b82f6",
          });
        const results = await Promise.all([copy(first), copy(second)]);
        expect(codes(results)).toEqual(["agent_name_taken", "ok"]);
      }
    });

    it("deux HireAgent du même nom dans le même bureau : noms distincts (verrou du bureau)", async () => {
      const { hire, open, deps } = await setup();
      const namesIn = async (officeId: string) =>
        (await deps[0].run((tx) => tx.agents.list({ officeId }))).map((agent) => agent.name);
      for (let round = 0; round < ROUNDS; round += 1) {
        const officeId = await open(5, 0);
        const results = await Promise.all([
          hire.execute({ ...draft, name: "Rose", officeId }),
          hire.execute({ ...draft, name: "Rose", officeId }),
        ]);
        expect(codes(results)).toEqual(["ok", "ok"]);
        const returned = results.map((r) => (r.ok ? r.value.name : "")).sort();
        expect(returned).toEqual(["Rose", "Rose (2)"]);
        expect((await namesIn(officeId)).sort()).toEqual(["Rose", "Rose (2)"]);
      }
    });

    it("deux embauches simultanées du même profil dans deux bureaux : une seule réussit (index unique, #299)", async () => {
      const { hire, open, deps } = await setup();
      for (let round = 0; round < ROUNDS; round += 1) {
        await resetTables(pool);
        const first = await open(3, 0);
        const second = await open(3, 0);
        const results = await Promise.all([
          hire.execute({ ...draft, profileId: "reviewer", officeId: first }),
          hire.execute({ ...draft, profileId: "reviewer", officeId: second }),
        ]);
        expect(codes(results)).toEqual(["ok", "profile_already_hired"]);
        const rows = await deps[0].run((tx) => tx.agents.list());
        expect(rows.filter((agent) => agent.profileId === "reviewer")).toHaveLength(1);
      }
    });

    it("MoveAgent contre HireAgent vers le même bureau presque plein : jamais plus de places que d'agents", async () => {
      const { hire, move, open, headcount } = await setup();
      for (let round = 0; round < ROUNDS; round += 1) {
        const target = await open(3, 2);
        const source = await open(3, 0);
        const mover = await hire.execute({ ...draft, officeId: source });
        if (!mover.ok) throw new Error(mover.error.message);
        const results = await Promise.all([
          move.execute(mover.value.id, target),
          hire.execute({ ...draft, officeId: target }),
        ]);
        expect(codes(results)).toEqual(["office_full", "ok"]);
        expect(await headcount(target)).toBe(3);
      }
    });

    it("UpdateAgentGroup contre MoveAgent : un agent parti n'est jamais membre (verrou de répartition, #413)", async () => {
      const { deps, hire, move, open } = await setup();
      for (let round = 0; round < ROUNDS; round += 1) {
        const source = await open(3, 0);
        const target = await open(3, 0);
        const agent = await hire.execute({ ...draft, officeId: source });
        if (!agent.ok) throw new Error(agent.error.message);
        const group = await new CreateAgentGroup(...deps).execute(source, {
          name: "Devs",
          memberIds: [],
        });
        if (!group.ok) throw new Error(group.error.message);
        const [moved, updated] = await Promise.all([
          move.execute(agent.value.id, target),
          new UpdateAgentGroup(deps[0], deps[2]).execute(group.value.id, {
            memberIds: [agent.value.id],
          }),
        ]);
        expect(moved.ok).toBe(true);
        expect(codes([updated])[0]).toMatch(/^(?:ok|agent_not_in_office)$/);
        const stored = await deps[0].run((tx) => tx.agentGroups.get(group.value.id));
        expect(stored?.memberIds).toEqual([]);
      }
    });

    it("UpdateOffice (baisse des places) contre HireAgent : l'effectif ne dépasse jamais les places", async () => {
      const { hire, update, open, headcount, seats } = await setup();
      for (let round = 0; round < ROUNDS; round += 1) {
        const officeId = await open(4, 3);
        const results = await Promise.all([
          update.execute(officeId, { seats: 3 }),
          hire.execute({ ...draft, officeId }),
        ]);
        expect(codes(results)).toContain("ok");
        expect(codes(results).filter((code) => code !== "ok")).toEqual([
          expect.stringMatching(/^(?:office_full|seats_below_headcount)$/),
        ]);
        expect(await headcount(officeId)).toBeLessThanOrEqual(await seats(officeId));
        expect(results.filter((r) => r.ok)).toHaveLength(1);
      }
    });
    it("UpdateOffice (dossier) contre ApplyTaskLifecycleEvent started : le dossier ne change jamais sous une tâche qui démarre", async () => {
      const { deps, hire, update, open, workingDirectory } = await setup();
      const apply = new ApplyTaskLifecycleEvent(...deps);
      for (let round = 0; round < ROUNDS; round += 1) {
        const officeId = await open(3, 0);
        const agent = await hire.execute({ ...draft, officeId });
        if (!agent.ok) throw new Error(agent.error.message);
        const task = await new CreateTask(...deps).execute({
          officeId,
          title: "Écrire",
          description: "",
          agentId: agent.value.id,
        });
        if (!task.ok) throw new Error(task.error.message);
        // Un `started` n'est accepté que pour une tâche réservée : on la réserve d'abord.
        const attemptId = crypto.randomUUID();
        await pool.query(
          "UPDATE tasks SET attempt_id = $1, attempt_claimed_at = now() WHERE id = $2",
          [attemptId, task.value.id],
        );
        const [updated, started] = await Promise.all([
          update.execute(officeId, { workingDirectory: "autre" }),
          apply.execute({
            type: "started",
            taskId: task.value.id,
            agentId: agent.value.id,
            attemptId,
          }),
        ]);
        expect(started).toEqual({ ok: true, value: { outcome: "applied" } });
        expect(updated).toMatchObject({ ok: false, error: { code: "task_in_progress" } });
        expect(await workingDirectory(officeId)).toBe("dossier");
        const status = await pool.query("SELECT status FROM tasks WHERE id = $1", [task.value.id]);
        expect(status.rows[0].status).toBe("in_progress");
      }
    });

    it("deux ClaimTasksForDispatch simultanés : la tâche n'est réservée qu'une fois (verrou de répartition)", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        // Base neuve à chaque tour : les réservations s'accumuleraient jusqu'à la limite d'agents (#409).
        const { deps, hire, open } = await setup();
        const claim = new ClaimTasksForDispatch(...deps);
        const officeId = await open(3, 0);
        const agent = await hire.execute({ ...draft, officeId });
        if (!agent.ok) throw new Error(agent.error.message);
        const task = await new CreateTask(...deps).execute({
          officeId,
          title: "Écrire",
          description: "",
          agentId: agent.value.id,
        });
        if (!task.ok) throw new Error(task.error.message);
        const results = await Promise.all([claim.execute(64), claim.execute(64)]);
        const claimed = results.flatMap((r) => (r.ok ? r.value : []));
        expect(claimed.filter((a) => a.taskId === task.value.id)).toHaveLength(1);
        const row = await pool.query("SELECT attempt_id FROM tasks WHERE id = $1", [task.value.id]);
        expect(row.rows[0].attempt_id).toBe(
          claimed.find((a) => a.taskId === task.value.id)?.attemptId,
        );
      }
    });

    it("deux répartitions simultanées d'une tâche de groupe : une tentative, un agent (#415)", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const { deps, hire, open } = await setup();
        const claim = new ClaimTasksForDispatch(...deps);
        const officeId = await open(3, 0);
        const memberIds: string[] = [];
        for (let n = 0; n < 2; n += 1) {
          const agent = await hire.execute({ ...draft, officeId });
          if (!agent.ok) throw new Error(agent.error.message);
          memberIds.push(agent.value.id);
        }
        const group = await new CreateAgentGroup(...deps).execute(officeId, {
          name: "Développeurs",
          memberIds,
        });
        if (!group.ok) throw new Error(group.error.message);
        const task = await new CreateTask(...deps).execute({
          officeId,
          title: "Écrire",
          description: "",
          groupId: group.value.id,
        });
        if (!task.ok) throw new Error(task.error.message);
        const results = await Promise.all([claim.execute(64), claim.execute(64)]);
        const claimed = results.flatMap((r) => (r.ok ? r.value : []));
        expect(claimed).toHaveLength(1);
        const row = await pool.query("SELECT attempt_id, agent_id FROM tasks WHERE id = $1", [
          task.value.id,
        ]);
        expect(row.rows).toEqual([
          { attempt_id: claimed[0]?.attemptId, agent_id: claimed[0]?.agent.id },
        ]);
        expect(claimed[0]?.agent.id).toBe(memberIds[0]);
      }
    });

    it("répartitions simultanées : chaque entreprise atteint sa limite sans jamais la dépasser (#409)", async () => {
      const store = new DrizzleOrganisationStore(drizzle(pool));
      const ids = new CryptoIdGenerator();
      const clock = new SystemClock();
      const limits = [
        [TEST_COMPANY_A, 2],
        [TEST_COMPANY_B, 4],
      ] as const;
      for (let round = 0; round < ROUNDS; round += 1) {
        await resetTables(pool);
        for (const [companyId, limit] of limits) {
          await insertCompany(pool, companyId);
          await pool.query("UPDATE companies SET max_concurrent_agents = $2 WHERE id = $1", [
            companyId,
            limit,
          ]);
          const deps = [store.forCompany(companyId), ids, clock] as const;
          const office = await new OpenOffice(...deps).execute({
            name: "Bureau",
            workingDirectory: "dossier",
            seats: 6,
          });
          if (!office.ok) throw new Error(office.error.message);
          const officeId = office.value.id;
          for (let n = 0; n < 6; n += 1) {
            const agent = await new HireAgent(...deps).execute({ ...draft, officeId });
            if (!agent.ok) throw new Error(agent.error.message);
            const task = await new CreateTask(...deps).execute({
              officeId,
              title: `Tâche ${n}`,
              description: "",
              agentId: agent.value.id,
            });
            if (!task.ok) throw new Error(task.error.message);
          }
        }
        const claims = limits.map(
          ([companyId]) => new ClaimTasksForDispatch(store.forCompany(companyId), ids, clock),
        );
        await Promise.all([...claims, ...claims].map((claim) => claim.execute(64)));
        for (const [companyId, limit] of limits) {
          const { rows } = await pool.query(
            "SELECT count(*)::int AS n FROM tasks WHERE company_id = $1 AND attempt_id IS NOT NULL",
            [companyId],
          );
          expect(rows[0].n).toBe(limit);
        }
      }
    });

    it("la limite est lue une fois le verrou obtenu : une baisse validée pendant l'attente s'applique (#409)", async () => {
      const { deps, hire, open } = await setup();
      const officeId = await open(3, 0);
      for (let n = 0; n < 3; n += 1) {
        const agent = await hire.execute({ ...draft, officeId });
        if (!agent.ok) throw new Error(agent.error.message);
        const task = await new CreateTask(...deps).execute({
          officeId,
          title: `Tâche ${n}`,
          description: "",
          agentId: agent.value.id,
        });
        if (!task.ok) throw new Error(task.error.message);
      }
      const holder = await pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query(
          `select pg_advisory_xact_lock(hashtext('open-space:task-dispatch:${TEST_COMPANY_ID}'))`,
        );
        const claiming = new ClaimTasksForDispatch(...deps).execute(64);
        await new Promise((resolve) => setTimeout(resolve, 300));
        await pool.query("UPDATE companies SET max_concurrent_agents = 1 WHERE id = $1", [
          TEST_COMPANY_ID,
        ]);
        await holder.query("COMMIT");
        const claimed = await claiming;
        expect(claimed.ok && claimed.value).toHaveLength(1);
      } finally {
        holder.release();
      }
    });

    it("UpdateCompany attend une modification en cours et ne l'écrase pas (#409)", async () => {
      await resetTables(pool);
      const update = new UpdateCompany(
        new DrizzleCompanyUnitOfWork(drizzle(pool)),
        new SystemClock(),
      );
      const holder = await pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("UPDATE companies SET max_concurrent_agents = 1 WHERE id = $1", [
          TEST_COMPANY_ID,
        ]);
        const renaming = update.execute({ userId: `owner-${TEST_COMPANY_ID}` }, TEST_COMPANY_ID, {
          name: "Acme",
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        await holder.query("COMMIT");
        expect(await renaming).toMatchObject({
          ok: true,
          value: { name: "Acme", maxConcurrentAgents: 1 },
        });
      } finally {
        holder.release();
      }
    });

    it("deux ReconcileRunningTasks simultanés : la perte n'est déclarée et journalisée qu'une fois", async () => {
      const { deps, hire, open } = await setup();
      const reconcile = new ReconcileRunningTasks(...deps);
      const officeId = await open(3, 0);
      const agent = await hire.execute({ ...draft, officeId });
      if (!agent.ok) throw new Error(agent.error.message);
      const task = await new CreateTask(...deps).execute({
        officeId,
        title: "Écrire",
        description: "",
        agentId: agent.value.id,
      });
      if (!task.ok) throw new Error(task.error.message);
      await pool.query(
        `UPDATE tasks SET status = 'in_progress', attempt_id = $2, attempt_claimed_at = now() - interval '1 hour' WHERE id = $1`,
        [task.value.id, crypto.randomUUID()],
      );
      const results = await Promise.all([
        reconcile.execute({ alive: [] }),
        reconcile.execute({ alive: [] }),
      ]);
      const lost = results.flatMap((r) => (r.ok ? r.value.lost : []));
      expect(lost).toEqual([task.value.id]);
      const journal = await pool.query(
        "SELECT count(*) FROM activity_entries WHERE kind = 'task.lost'",
      );
      expect(Number(journal.rows[0].count)).toBe(1);
    });

    it("ClaimTasksForDispatch attend le verrou de répartition tenu par une autre transaction", async () => {
      const { deps } = await setup();
      const holder = await pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query(
          `select pg_advisory_xact_lock(hashtext('open-space:task-dispatch:${TEST_COMPANY_ID}'))`,
        );
        let settled = false;
        const claiming = new ClaimTasksForDispatch(...deps).execute(64).finally(() => {
          settled = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(settled).toBe(false);
        await holder.query("COMMIT");
        await expect(claiming).resolves.toEqual({ ok: true, value: [] });
      } finally {
        holder.release();
      }
    });

    it("deux créations simultanées sur le même emplacement : une seule réussit", async () => {
      const { deps, open } = await setup();
      const create = new OpenOffice(...deps);
      await open(3, 0); // premier bureau en (0, 0)
      const slots = async () =>
        (await pool.query("SELECT slot_x, slot_y FROM offices ORDER BY slot_x, slot_y")).rows;
      for (let round = 0; round < ROUNDS; round += 1) {
        const target = { x: round + 1, y: 0 };
        // Chaîne contiguë : le voisin de gauche existe, la cellule visée est libre.
        const request = { name: "Bureau", workingDirectory: "dossier", seats: 3, slot: target };
        const results = await Promise.all([create.execute(request), create.execute(request)]);
        expect(codes(results)).toEqual(["ok", "slot_taken"]);
        expect(await slots()).toHaveLength(round + 2);
      }
    });

    it("deux créations simultanées sans emplacement : deux emplacements distincts", async () => {
      const { deps, open } = await setup();
      const create = new OpenOffice(...deps);
      await open(3, 0);
      for (let round = 0; round < ROUNDS; round += 1) {
        const request = { name: "Bureau", workingDirectory: "dossier", seats: 3 };
        const results = await Promise.all([create.execute(request), create.execute(request)]);
        expect(codes(results)).toEqual(["ok", "ok"]);
        const rows = await pool.query(
          "SELECT count(DISTINCT (slot_x, slot_y)) AS d, count(*) AS n FROM offices",
        );
        expect(rows.rows[0].d).toBe(rows.rows[0].n);
      }
    });

    it("sans verrou ni contrôle, la contrainte d'unicité refuse encore le doublon (filet)", async () => {
      const { open } = await setup();
      await open(3, 0);
      const repository = new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID);
      const clash = openOffice(
        { id: crypto.randomUUID(), now: 1 },
        {
          name: "Doublon",
          workingDirectory: "doublon",
          seats: 3,
          slot: { x: 0, y: 0 },
        },
        [],
      );
      if (!clash.ok) throw new Error(clash.error.message);
      await expect(repository.run((tx) => tx.offices.save(clash.value))).rejects.toBeInstanceOf(
        SlotTakenError,
      );
    });

    it("CloseOffice attend le verrou de création tenu par une autre transaction", async () => {
      const { deps, open } = await setup();
      const first = await open(3, 0);
      const holder = await pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query(
          `select pg_advisory_xact_lock(hashtext('open-space:office-creation:${TEST_COMPANY_ID}'))`,
        );
        let settled = false;
        const closing = new CloseOffice(...deps).execute(first).finally(() => {
          settled = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(settled).toBe(false);
        await holder.query("COMMIT");
        expect(await closing).toMatchObject({ ok: true });
      } finally {
        holder.release();
      }
    });

    it("ouverture voisine de (1,0) contre fermeture de (1,0) : l'issue est toujours celle d'un ordre série", async () => {
      const { deps } = await setup();
      for (let round = 0; round < ROUNDS; round += 1) {
        await resetTables(pool);
        const create = new OpenOffice(...deps);
        const draft = { name: "Bureau", workingDirectory: "dossier", seats: 3 };
        const origin = await create.execute({ ...draft, slot: { x: 0, y: 0 } });
        const middle = await create.execute({ ...draft, slot: { x: 1, y: 0 } });
        if (!origin.ok || !middle.ok) throw new Error("bureaux de départ attendus");
        const [closed, opened] = await Promise.all([
          new CloseOffice(...deps).execute(middle.value.id),
          create.execute({ ...draft, slot: { x: 2, y: 0 } }),
        ]);
        const slots = (await pool.query("SELECT slot_x FROM offices ORDER BY slot_x")).rows.map(
          (row) => row.slot_x,
        );
        expect(closed.ok).toBe(true);
        if (opened.ok) {
          // Ouverture puis fermeture : (2,0) était voisin de (1,0) au moment de l'ouverture.
          expect(slots).toEqual([0, 2]);
        } else {
          // Fermeture puis ouverture : (2,0) ne touche plus aucune pièce, refusé proprement.
          expect(opened.error.code).toBe("slot_not_adjacent");
          expect(slots).toEqual([0]);
        }
      }
    });

    it("deux SeedOrganisation concurrents : un seul bureau, trois agents (verrou consultatif)", async () => {
      const { deps } = await setup();
      const seed = () =>
        new SeedOrganisation(
          new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID),
          new OpenOffice(...deps),
          new HireAgent(...deps),
        );
      for (let round = 0; round < ROUNDS; round += 1) {
        await resetTables(pool);
        const results = await Promise.all([seed().execute(), seed().execute()]);
        expect(codes(results)).toEqual(["ok", "ok"]);
        expect(results.map((r) => r.ok && r.value.seeded).sort()).toEqual([false, true]);
        const offices = await pool.query("SELECT count(*) FROM offices");
        const agents = await pool.query("SELECT count(*) FROM agents");
        expect([Number(offices.rows[0].count), Number(agents.rows[0].count)]).toEqual([1, 3]);
      }
    });

    it("un seed interrompu en cours de route n'écrit rien (une seule transaction)", async () => {
      const { deps } = await setup();
      const failingHire = new HireAgent(...deps);
      let hires = 0;
      const original = failingHire.executeIn.bind(failingHire);
      failingHire.executeIn = async (tx, input) => {
        hires += 1;
        if (hires === 3) throw new Error("panne");
        return original(tx, input);
      };
      const seed = new SeedOrganisation(
        new DrizzleOrganisationUnitOfWork(drizzle(pool), TEST_COMPANY_ID),
        new OpenOffice(...deps),
        failingHire,
      );
      await expect(seed.execute()).rejects.toThrow("panne");
      const rows = await pool.query(
        "SELECT (SELECT count(*) FROM offices) AS o, (SELECT count(*) FROM agents) AS a, (SELECT count(*) FROM activity_entries) AS l",
      );
      expect(rows.rows[0]).toEqual({ o: "0", a: "0", l: "0" });
    });
  });
});
