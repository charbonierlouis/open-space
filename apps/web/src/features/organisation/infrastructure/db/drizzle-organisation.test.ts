import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  describeAgentConversationIsolationContract,
  describeAgentConversationRepositoryContract,
} from "../../../../testing/agent-conversation-repository-contract";
import {
  describeCompanyIsolationContract,
  describeCrossCompanyIdCollisionContract,
  describeOrganisationRepositoryContract,
} from "../../../../testing/organisation-repository-contract";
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
import { engageCeo, openCeoOffice } from "../../domain/ceo";
import { CryptoIdGenerator } from "../system/crypto-id-generator";
import { DrizzleRateLimiter } from "./drizzle-rate-limiter";
import {
  DrizzleCompanyUnitOfWork,
  DrizzleOrganisationStore,
  DrizzleOrganisationUnitOfWork,
} from "./drizzle-unit-of-work";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_A,
  TEST_COMPANY_B,
  TEST_COMPANY_ID,
  createPgliteDatabase,
  insertCompany,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

// Tests lourds (des milliers de lignes en PGlite) : plus lents quand la CI exécute en parallèle
// d'autres suites coûteuses (navigateur réel du bridge). Délai propre, sans toucher au défaut.
const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

let database: Awaited<ReturnType<typeof createPgliteDatabase>>;

beforeAll(async () => {
  database = await createPgliteDatabase();
}, HEAVY_PGLITE_TIMEOUT_MS);

afterAll(async () => {
  removeTemporaryMigrationFolders();
  await database.close();
});

/**
 * Même suite de contrat que le faux en mémoire, contre le vrai schéma (migrations de
 * `apps/web/drizzle`). PGlite est mono-connexion : il sérialise les transactions, donc le test de
 * concurrence de la suite passe sans prouver les verrous ; la preuve est dans
 * `drizzle-organisation.postgres.test.ts` (Postgres réel, opt-in).
 */
describeOrganisationRepositoryContract("Drizzle/PGlite", async () => {
  await database.reset();
  return new DrizzleOrganisationUnitOfWork(database.db, TEST_COMPANY_ID);
});

describeRoutineRepositoryContract("Drizzle/PGlite", async () => {
  await database.reset();
  return new DrizzleOrganisationUnitOfWork(database.db, TEST_COMPANY_ID);
});

describeRoutineMaterializationContract("Drizzle/PGlite", async () => {
  await database.reset();
  return {
    uow: new DrizzleOrganisationUnitOfWork(database.db, TEST_COMPANY_ID),
    ids: new CryptoIdGenerator(),
  };
});

describeRoutineIsolationContract("Drizzle/PGlite", async () => {
  await database.reset();
  await insertCompany(database.db.$client, TEST_COMPANY_A);
  await insertCompany(database.db.$client, TEST_COMPANY_B);
  return {
    store: new DrizzleOrganisationStore(database.db),
    companyA: TEST_COMPANY_A,
    companyB: TEST_COMPANY_B,
  };
});

describeConversationRepositoryContract("Drizzle/PGlite", async () => {
  await database.reset();
  return new DrizzleOrganisationUnitOfWork(database.db, TEST_COMPANY_ID);
});

describeConversationIsolationContract("Drizzle/PGlite", async () => {
  await database.reset();
  await insertCompany(database.db.$client, TEST_COMPANY_A);
  await insertCompany(database.db.$client, TEST_COMPANY_B);
  return {
    store: new DrizzleOrganisationStore(database.db),
    companyA: TEST_COMPANY_A,
    companyB: TEST_COMPANY_B,
  };
});

describeAgentConversationRepositoryContract("Drizzle/PGlite", async () => {
  await database.reset();
  return new DrizzleOrganisationUnitOfWork(database.db, TEST_COMPANY_ID);
});

describeAgentConversationIsolationContract("Drizzle/PGlite", async () => {
  await database.reset();
  await insertCompany(database.db.$client, TEST_COMPANY_A);
  await insertCompany(database.db.$client, TEST_COMPANY_B);
  return {
    store: new DrizzleOrganisationStore(database.db),
    companyA: TEST_COMPANY_A,
    companyB: TEST_COMPANY_B,
  };
});

describeRateLimiterContract("Drizzle/PGlite", async () => {
  await database.reset();
  const clock = new FakeClock(125_000);
  return {
    limiter: new DrizzleRateLimiter(database.db, clock),
    clock,
    windowCount: async () => {
      const { rows } = await database.db.$client.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM rate_limit_windows",
      );
      return rows[0]!.n;
    },
  };
});

describeCompanyRepositoryContract("Drizzle/PGlite", async () => {
  await database.reset();
  return new DrizzleCompanyUnitOfWork(database.db);
});

describeAgentLimitContract("Drizzle/PGlite", async () => {
  await database.reset();
  return {
    companies: new DrizzleCompanyUnitOfWork(database.db),
    store: new DrizzleOrganisationStore(database.db),
  };
});

describeCompanyIsolationContract("Drizzle/PGlite", async () => {
  await database.reset();
  await insertCompany(database.db.$client, TEST_COMPANY_A);
  await insertCompany(database.db.$client, TEST_COMPANY_B);
  return {
    store: new DrizzleOrganisationStore(database.db),
    companyA: TEST_COMPANY_A,
    companyB: TEST_COMPANY_B,
  };
});

describeCrossCompanyIdCollisionContract("Drizzle/PGlite", async () => {
  await database.reset();
  await insertCompany(database.db.$client, TEST_COMPANY_A);
  await insertCompany(database.db.$client, TEST_COMPANY_B);
  return {
    store: new DrizzleOrganisationStore(database.db),
    companyA: TEST_COMPANY_A,
    companyB: TEST_COMPANY_B,
  };
});

describe("schéma (filets SQL)", () => {
  it("refuse un statut de tâche inconnu (contrainte CHECK)", async () => {
    await database.reset();
    await expect(
      database.db.$client.query(
        `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
         VALUES ('${TEST_COMPANY_ID}', '00000000-0000-4000-8000-000000000001', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
      ),
    ).resolves.toBeDefined();
    await expect(
      database.db.$client.query(
        `INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, created_at, updated_at)
         VALUES ('${TEST_COMPANY_ID}', '00000000-0000-4000-8000-000000000002', 'T', '', 'bizarre',
                 '00000000-0000-4000-8000-000000000001', false, now(), now())`,
      ),
    ).rejects.toThrow();
  });

  it("refuse un nombre de places hors bornes (contrainte CHECK)", async () => {
    await database.reset();
    await expect(
      database.db.$client.query(
        `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
         VALUES ('${TEST_COMPANY_ID}', '00000000-0000-4000-8000-000000000001', 'B', 'b', 9, 0, 0, 'light_wood', now(), now())`,
      ),
    ).rejects.toThrow();
  });
});

const insertOffice = (
  slot: string,
  ambiance: string,
  id = "00000000-0000-4000-8000-000000000001",
) =>
  database.db.$client.query(
    `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
     VALUES ('${TEST_COMPANY_ID}', '${id}', 'B', 'b', 3, ${slot}, '${ambiance}', now(), now())`,
  );

describe("schéma : emplacement et ambiance (filets SQL)", () => {
  it("refuse deux bureaux sur la même cellule (unicité slot_x, slot_y)", async () => {
    await database.reset();
    await insertOffice("2, 3", "garden");
    await expect(
      insertOffice("2, 3", "garden", "00000000-0000-4000-8000-000000000002"),
    ).rejects.toThrow(/offices_slot_unique/);
  });

  it.each(["51, 0", "0, -51"])("refuse une cellule hors de l'étage (%s)", async (slot) => {
    await database.reset();
    await expect(insertOffice(slot, "garden")).rejects.toThrow(/offices_slot_bounds_check/);
  });

  it("refuse une ambiance hors de la liste fermée", async () => {
    await database.reset();
    await expect(insertOffice("0, 0", "marbre")).rejects.toThrow(/offices_ambiance_check/);
  });
});

describe("migration 0001 : bureaux existants", { timeout: HEAVY_PGLITE_TIMEOUT_MS }, () => {
  it("leur donne des emplacements contigus (0,0), (1,0), (2,0) par date de création, l'ambiance par défaut, sans perdre de données", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    // Base « avant » : seulement la migration initiale (sans emplacement ni ambiance).
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(1) });
    await client.exec(`
      INSERT INTO offices (id, name, working_directory, seats, created_at, updated_at) VALUES
        ('00000000-0000-4000-8000-00000000000c', 'Troisième', 'c', 5, '2026-03-01T00:00:00Z', '2026-03-01T00:00:00Z'),
        ('00000000-0000-4000-8000-00000000000a', 'Premier', 'a', 3, '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'),
        ('00000000-0000-4000-8000-00000000000b', 'Deuxième', 'b', 4, '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z');
      INSERT INTO agents (id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
        VALUES ('00000000-0000-4000-8000-0000000000a1', 'Ada', 'Dev', '', '{Read}', 'ask_always', '', '{"color":"#112233"}',
                '00000000-0000-4000-8000-00000000000a', now(), now());
    `);

    // Les migrations suivantes, avec le vrai dossier.
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

    const { rows } = await client.query<{
      name: string;
      working_directory: string;
      seats: number;
      slot_x: number;
      slot_y: number;
      ambiance: string;
    }>(
      "SELECT name, working_directory, seats, slot_x, slot_y, ambiance FROM offices WHERE kind = 'standard' ORDER BY slot_x",
    );
    expect(rows).toEqual([
      {
        name: "Premier",
        working_directory: "a",
        seats: 3,
        slot_x: 0,
        slot_y: 0,
        ambiance: "light_wood",
      },
      {
        name: "Deuxième",
        working_directory: "b",
        seats: 4,
        slot_x: 1,
        slot_y: 0,
        ambiance: "light_wood",
      },
      {
        name: "Troisième",
        working_directory: "c",
        seats: 5,
        slot_x: 2,
        slot_y: 0,
        ambiance: "light_wood",
      },
    ]);
    const agents = await client.query("SELECT count(*)::int AS n FROM agents WHERE kind = 'hired'");
    expect(agents.rows).toEqual([{ n: 1 }]);
    // Colonnes NOT NULL une fois remplies : plus d'insertion sans emplacement.
    await expect(
      client.query(
        `INSERT INTO offices (id, name, working_directory, seats, created_at, updated_at)
         VALUES ('00000000-0000-4000-8000-0000000000dd', 'X', 'x', 3, now(), now())`,
      ),
    ).rejects.toThrow();
    await client.close();
  });

  it(
    "lève une erreur claire au-delà de 2 601 bureaux, avant toute contrainte",
    async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(1) });
      await client.exec(`
      INSERT INTO offices (id, name, working_directory, seats, created_at, updated_at)
      SELECT gen_random_uuid(), 'B' || n, 'b' || n, 3, now(), now() FROM generate_series(1, 2602) AS n;
    `);
      // drizzle enveloppe l'erreur Postgres : le message de la migration est dans `cause`.
      const failure = await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER }).catch(
        (error: Error & { cause?: Error }) => error,
      );
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error & { cause?: Error }).cause?.message).toMatch(
        /2601.*2602|2602.*2601/,
      );
      await client.close();
    },
    HEAVY_PGLITE_TIMEOUT_MS,
  );

  it(
    "accepte exactement 2 601 bureaux (51 × 51, dans les bornes)",
    async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(1) });
      await client.exec(`
      INSERT INTO offices (id, name, working_directory, seats, created_at, updated_at)
      SELECT gen_random_uuid(), 'B' || n, 'b' || n, 3, now(), now() FROM generate_series(1, 2601) AS n;
    `);
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      expect(
        (await client.query("SELECT count(*)::int AS n FROM offices WHERE kind = 'standard'")).rows,
      ).toEqual([{ n: 2601 }]);
      await client.close();
    },
    HEAVY_PGLITE_TIMEOUT_MS,
  );

  it("n'échoue pas sur une base sans bureau", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(1) });
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    expect((await client.query("SELECT count(*)::int AS n FROM offices")).rows).toEqual([{ n: 0 }]);
    await client.close();
  });
});

describe(
  "migration 0003 : backlog et retour de relecture (#10)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    const OFFICE = "00000000-0000-4000-8000-000000000001";
    const AGENT = "00000000-0000-4000-8000-0000000000a1";
    const task = (n: number) => `00000000-0000-4000-8000-00000000010${n}`;

    const seed = async (client: PGlite) => {
      await client.exec(`
      INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now());
      INSERT INTO agents (id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
        VALUES ('${AGENT}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '{"color":"#112233"}', '${OFFICE}', now(), now());
      INSERT INTO tasks (id, title, description, status, office_id, agent_id, result, result_truncated, created_at, updated_at) VALUES
        ('${task(1)}', 'sans agent', '', 'todo', '${OFFICE}', NULL, NULL, false, now(), now()),
        ('${task(2)}', 'avec agent', '', 'todo', '${OFFICE}', '${AGENT}', NULL, false, now(), now()),
        ('${task(3)}', 'en cours', '', 'in_progress', '${OFFICE}', '${AGENT}', NULL, false, now(), now()),
        ('${task(4)}', 'relue sans agent', '', 'review', '${OFFICE}', NULL, 'r', false, now(), now()),
        ('${task(5)}', 'finie sans agent', '', 'done', '${OFFICE}', NULL, 'r', false, now(), now());
    `);
    };

    it(
      "passe en backlog les tâches à faire sans agent, sans toucher aux autres ni rien perdre",
      async () => {
        const client = new PGlite();
        const db = drizzle(client);
        await migrate(db, { migrationsFolder: migrationsFolderUpTo(3) });
        await seed(client);
        await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
        const { rows } = await client.query<{
          title: string;
          status: string;
          agent_id: string | null;
          result: string | null;
          feedback: string | null;
          reviewed_result: string | null;
          reviewed_result_truncated: boolean;
        }>(
          "SELECT title, status, agent_id, result, feedback, reviewed_result, reviewed_result_truncated FROM tasks ORDER BY id",
        );
        expect(rows).toEqual([
          {
            title: "sans agent",
            status: "backlog",
            agent_id: null,
            result: null,
            feedback: null,
            reviewed_result: null,
            reviewed_result_truncated: false,
          },
          {
            title: "avec agent",
            status: "todo",
            agent_id: AGENT,
            result: null,
            feedback: null,
            reviewed_result: null,
            reviewed_result_truncated: false,
          },
          {
            title: "en cours",
            status: "in_progress",
            agent_id: AGENT,
            result: null,
            feedback: null,
            reviewed_result: null,
            reviewed_result_truncated: false,
          },
          {
            title: "relue sans agent",
            status: "review",
            agent_id: null,
            result: "r",
            feedback: null,
            reviewed_result: null,
            reviewed_result_truncated: false,
          },
          {
            title: "finie sans agent",
            status: "done",
            agent_id: null,
            result: "r",
            feedback: null,
            reviewed_result: null,
            reviewed_result_truncated: false,
          },
        ]);
        await client.close();
      },
      HEAVY_PGLITE_TIMEOUT_MS,
    );

    it("la contrainte accepte backlog, refuse toujours un statut inconnu, et feedback est nullable", async () => {
      await database.reset();
      const query = (status: string, feedback: string) =>
        database.db.$client.query(
          `INSERT INTO tasks (company_id, id, title, description, status, office_id, feedback, result_truncated, created_at, updated_at)
         VALUES ('${TEST_COMPANY_ID}', gen_random_uuid(), 'T', '', '${status}', '${OFFICE}', ${feedback}, false, now(), now())`,
        );
      await database.db.$client.query(
        `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
       VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
      );
      await expect(query("backlog", "NULL")).resolves.toBeDefined();
      await expect(query("backlog", "'Reprends'")).resolves.toBeDefined();
      await expect(query("bizarre", "NULL")).rejects.toThrow(/tasks_status_check/);
    });
  },
);

describe(
  "migration 0002 : tentative d'une tâche (#56)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    const OFFICE = "00000000-0000-4000-8000-000000000001";
    const TASK = "00000000-0000-4000-8000-000000000002";

    it("ajoute les colonnes de la tentative, nulles pour les tâches existantes (rien n'est perdu)", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(2) });
      await client.exec(`
      INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now());
      INSERT INTO tasks (id, title, description, status, office_id, result_truncated, created_at, updated_at)
        VALUES ('${TASK}', 'T', 'd', 'in_progress', '${OFFICE}', false, now(), now());
    `);
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      const { rows } = await client.query<{
        title: string;
        status: string;
        attempt_id: string | null;
        attempt_claimed_at: string | null;
      }>("SELECT title, status, attempt_id, attempt_claimed_at FROM tasks");
      expect(rows).toEqual([
        { title: "T", status: "in_progress", attempt_id: null, attempt_claimed_at: null },
      ]);
      await client.close();
    });

    it("refuse une tentative à moitié renseignée (contrainte CHECK)", async () => {
      await database.reset();
      await database.db.$client.query(
        `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
       VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
      );
      const insert = (attempt: string) =>
        database.db.$client.query(
          `INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, ${attempt.split("|")[0]}, created_at, updated_at)
         VALUES ('${TEST_COMPANY_ID}', '${TASK}', 'T', '', 'todo', '${OFFICE}', false, ${attempt.split("|")[1]}, now(), now())`,
        );
      await expect(insert(`attempt_id|'00000000-0000-4000-8000-0000000000aa'`)).rejects.toThrow(
        /tasks_attempt_check/,
      );
      await expect(insert(`attempt_claimed_at|now()`)).rejects.toThrow(/tasks_attempt_check/);
    });
  },
);

describe("migration 0004 : catalogue personnel (#13)", { timeout: HEAVY_PGLITE_TIMEOUT_MS }, () => {
  const PROFILE = "00000000-0000-4000-8000-0000000000b1";

  it("ajoute la table sans toucher aux données existantes", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(4) });
    await client.exec(
      "INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000001', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())",
    );
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    expect(
      (await client.query("SELECT count(*)::int AS n FROM offices WHERE kind = 'standard'")).rows,
    ).toEqual([{ n: 1 }]);
    await client.exec(
      `INSERT INTO custom_profiles (company_id, id, name, job_title, instructions, capabilities, model, color, created_at) VALUES ((SELECT id FROM companies LIMIT 1), '${PROFILE}', 'Léa', 'Relectrice', 'Tu relis.', '{read}', 'haiku', '#3b82f6', now())`,
    );
    expect((await client.query("SELECT name FROM custom_profiles")).rows).toEqual([
      { name: "Léa" },
    ]);
    await client.close();
  });

  it("refuse un modèle de profil inconnu (filet SQL)", async () => {
    await database.reset();
    await expect(
      database.db.$client.query(
        `INSERT INTO custom_profiles (company_id, id, name, job_title, instructions, capabilities, model, color, created_at) VALUES ('${TEST_COMPANY_ID}', '${PROFILE}', 'L', 'R', 'x', '{read}', 'turbo', '#3b82f6', now())`,
      ),
    ).rejects.toThrow();
  });

  it("enregistre et relit un profil par le dépôt, dans l'ordre de création", async () => {
    await database.reset();
    const uow = new DrizzleOrganisationUnitOfWork(database.db, TEST_COMPANY_ID);
    const profile = (id: string, createdAt: number) => ({
      id,
      name: "Léa",
      jobTitle: "Relectrice",
      instructions: "Tu relis.",
      capabilities: ["read", "edit"] as const,
      model: "haiku" as const,
      color: "#3b82f6",
      createdAt,
    });
    await uow.run(async (tx) => {
      await tx.customProfiles.save(profile("00000000-0000-4000-8000-0000000000b2", 2));
      await tx.customProfiles.save(profile(PROFILE, 1));
    });
    const listed = await uow.run((tx) => tx.customProfiles.list());
    expect(listed.map((p) => p.id)).toEqual([PROFILE, "00000000-0000-4000-8000-0000000000b2"]);
    expect(listed[0]).toMatchObject({ capabilities: ["read", "edit"], createdAt: 1 });
  });
});

describe("schéma : entreprises (#76)", () => {
  const OFFICE = "00000000-0000-4000-8000-000000000001";
  const query = (sql: string) => database.db.$client.query(sql);
  const office = (company: string, slot: string, id = OFFICE) =>
    query(
      `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
       VALUES ('${company}', '${id}', 'B', 'b', 3, ${slot}, 'light_wood', now(), now())`,
    );

  it("refuse une donnée sans entreprise ou rattachée à une entreprise inconnue", async () => {
    await database.reset();
    await expect(
      query(
        `INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
         VALUES ('${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now())`,
      ),
    ).rejects.toThrow(/company_id/);
    await expect(office("00000000-0000-4000-8000-0000000000ff", "0, 0")).rejects.toThrow(
      /foreign key|violates/i,
    );
  });

  it("l'unicité des emplacements est par entreprise", async () => {
    await database.reset();
    await insertCompany(database.db.$client, TEST_COMPANY_A);
    await office(TEST_COMPANY_ID, "0, 0");
    await expect(
      office(TEST_COMPANY_A, "0, 0", "00000000-0000-4000-8000-000000000002"),
    ).resolves.toBeDefined();
    await expect(
      office(TEST_COMPANY_A, "0, 0", "00000000-0000-4000-8000-000000000003"),
    ).rejects.toThrow(/offices_slot_unique/);
  });

  it("un compte n'a qu'une entreprise, et il n'y a qu'une seule entreprise héritée", async () => {
    await database.reset();
    await expect(
      insertCompany(database.db.$client, TEST_COMPANY_A, "owner-" + TEST_COMPANY_ID),
    ).rejects.toThrow(/companies_owner_user_id_unique/);
    await insertCompany(database.db.$client, TEST_COMPANY_A, null);
    await expect(insertCompany(database.db.$client, TEST_COMPANY_B, null)).rejects.toThrow(
      /companies_single_legacy/,
    );
  });
});

describe(
  "migration 0005 : entreprises, données existantes rattachées à l'entreprise héritée (#76)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    const OFFICE = "00000000-0000-4000-8000-000000000001";
    const AGENT = "00000000-0000-4000-8000-0000000000a1";
    const TASK = "00000000-0000-4000-8000-000000000102";
    const PROFILE = "00000000-0000-4000-8000-0000000000b1";
    const ENTRY = "00000000-0000-4000-8000-0000000000e1";

    it("rattache bureaux, agents, tâches, profils et journal à UNE entreprise héritée sans propriétaire", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(5) });
      await client.exec(`
      INSERT INTO offices (id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now());
      INSERT INTO agents (id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
        VALUES ('${AGENT}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '{"color":"#112233"}', '${OFFICE}', now(), now());
      INSERT INTO tasks (id, title, description, status, office_id, agent_id, result_truncated, created_at, updated_at)
        VALUES ('${TASK}', 'T', '', 'todo', '${OFFICE}', '${AGENT}', false, now(), now());
      INSERT INTO custom_profiles (id, name, job_title, instructions, capabilities, speed, color, created_at)
        VALUES ('${PROFILE}', 'Léa', 'Relectrice', 'x', '{read}', 'fast', '#3b82f6', now());
      INSERT INTO activity_entries (id, at, kind, message) VALUES ('${ENTRY}', now(), 'office.opened', 'm');
    `);
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      const companies = (
        await client.query<{ id: string; owner_user_id: string | null; claimed_legacy: boolean }>(
          "SELECT id, owner_user_id, claimed_legacy FROM companies",
        )
      ).rows;
      expect(companies).toHaveLength(1);
      expect(companies[0]).toMatchObject({ owner_user_id: null, claimed_legacy: false });
      const legacy = companies[0]!.id;
      for (const table of ["offices", "agents", "tasks", "custom_profiles", "activity_entries"]) {
        const { rows } = await client.query<{ company_id: string }>(
          `SELECT DISTINCT company_id FROM ${table}`,
        );
        expect(rows, table).toEqual([{ company_id: legacy }]);
      }
      await client.close();
    });

    it("sans donnée existante, ne crée aucune entreprise (la première connexion en crée une vide)", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(5) });
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      expect((await client.query("SELECT count(*)::int AS n FROM companies")).rows).toEqual([
        { n: 0 },
      ]);
      await client.close();
    });
  },
);

describe("schéma : clés étrangères composites par entreprise (#123)", () => {
  const OFFICE_A = "00000000-0000-4000-8000-0000000000a0";
  const OFFICE_B = "00000000-0000-4000-8000-0000000000b0";
  const AGENT_A = "00000000-0000-4000-8000-0000000000a1";
  const AGENT_B = "00000000-0000-4000-8000-0000000000b1";
  const TASK = "00000000-0000-4000-8000-000000000102";
  const query = (sql: string) => database.db.$client.query(sql);

  const office = (company: string, id: string, x: number) =>
    query(
      `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
       VALUES ('${company}', '${id}', 'B', 'b', 3, ${x}, 0, 'light_wood', now(), now())`,
    );
  const agent = (company: string, id: string, officeId: string | null) =>
    query(
      `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
       VALUES ('${company}', '${id}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '{"color":"#112233"}', ${officeId === null ? "NULL" : `'${officeId}'`}, now(), now())`,
    );
  const task = (company: string, officeId: string, agentId: string | null) =>
    query(
      `INSERT INTO tasks (company_id, id, title, description, status, office_id, agent_id, result_truncated, created_at, updated_at)
       VALUES ('${company}', '${TASK}', 'T', '', 'todo', '${officeId}', ${agentId === null ? "NULL" : `'${agentId}'`}, false, now(), now())`,
    );

  async function twoCompanies() {
    await database.reset();
    await insertCompany(database.db.$client, TEST_COMPANY_A);
    await insertCompany(database.db.$client, TEST_COMPANY_B);
    await office(TEST_COMPANY_A, OFFICE_A, 0);
    await office(TEST_COMPANY_B, OFFICE_B, 0);
    await agent(TEST_COMPANY_A, AGENT_A, OFFICE_A);
    await agent(TEST_COMPANY_B, AGENT_B, OFFICE_B);
  }

  it("refuse un agent d'une entreprise rangé dans le bureau d'une autre", async () => {
    await twoCompanies();
    await expect(
      agent(TEST_COMPANY_A, "00000000-0000-4000-8000-0000000000a2", OFFICE_B),
    ).rejects.toThrow(/agents_company_office_fk/);
    await expect(
      query(`UPDATE agents SET office_id = '${OFFICE_B}' WHERE id = '${AGENT_A}'`),
    ).rejects.toThrow(/agents_company_office_fk/);
  });

  it("refuse une tâche dont le bureau ou l'agent appartient à une autre entreprise", async () => {
    await twoCompanies();
    await expect(task(TEST_COMPANY_A, OFFICE_B, null)).rejects.toThrow(/tasks_company_office_fk/);
    await expect(task(TEST_COMPANY_A, OFFICE_A, AGENT_B)).rejects.toThrow(/tasks_company_agent_fk/);
  });

  it("accepte les références de la même entreprise, et un agent ou un bureau absent (nul)", async () => {
    await twoCompanies();
    await agent(TEST_COMPANY_A, "00000000-0000-4000-8000-0000000000a2", null);
    await expect(task(TEST_COMPANY_A, OFFICE_A, AGENT_A)).resolves.toBeDefined();
  });

  it("refuse de supprimer un bureau ou un agent encore référencé (restrict)", async () => {
    await twoCompanies();
    await task(TEST_COMPANY_A, OFFICE_A, AGENT_A);
    await expect(query(`DELETE FROM agents WHERE id = '${AGENT_A}'`)).rejects.toThrow(
      /tasks_company_agent_fk/,
    );
    await expect(query(`DELETE FROM offices WHERE id = '${OFFICE_A}'`)).rejects.toThrow(
      /agents_company_office_fk|tasks_company_office_fk/,
    );
  });

  it("congédier un agent par le dépôt vide toujours l'agent de ses tâches (elles survivent)", async () => {
    await twoCompanies();
    await task(TEST_COMPANY_A, OFFICE_A, AGENT_A);
    const uow = new DrizzleOrganisationUnitOfWork(database.db, TEST_COMPANY_A);
    await uow.run((tx) => tx.agents.delete(AGENT_A));
    const { rows } = await query(`SELECT agent_id FROM tasks WHERE id = '${TASK}'`);
    expect(rows).toEqual([{ agent_id: null }]);
  });
});

describe(
  "migration 0006 : clés étrangères composites sur des données existantes (#123)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    const COMPANY = "00000000-0000-4000-8000-0000000000c1";
    const OTHER = "00000000-0000-4000-8000-0000000000c2";
    const OFFICE = "00000000-0000-4000-8000-000000000001";
    const AGENT = "00000000-0000-4000-8000-0000000000a1";
    const TASK = "00000000-0000-4000-8000-000000000102";

    async function before() {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(6) });
      await client.exec(`
      INSERT INTO companies (id, name, owner_user_id, claimed_legacy, created_at, updated_at)
        VALUES ('${COMPANY}', 'E', 'u1', false, now(), now()), ('${OTHER}', 'F', 'u2', false, now(), now());
      INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${COMPANY}', '${OFFICE}', 'B', 'b', 3, 0, 0, 'light_wood', now(), now());
      INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
        VALUES ('${COMPANY}', '${AGENT}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '{"color":"#112233"}', '${OFFICE}', now(), now());
    `);
      return { client, db };
    }

    it("conserve les données cohérentes et pose les contraintes", async () => {
      const { client, db } = await before();
      await client.exec(`
      INSERT INTO tasks (company_id, id, title, description, status, office_id, agent_id, result_truncated, created_at, updated_at)
        VALUES ('${COMPANY}', '${TASK}', 'T', '', 'todo', '${OFFICE}', '${AGENT}', false, now(), now());
    `);
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      expect((await client.query("SELECT id FROM tasks")).rows).toEqual([{ id: TASK }]);
      expect((await client.query("SELECT id FROM agents WHERE kind = 'hired'")).rows).toEqual([
        { id: AGENT },
      ]);
      const names = (
        await client.query<{ conname: string }>(
          "SELECT conname FROM pg_constraint WHERE conname IN ('agents_company_office_fk', 'tasks_company_office_fk', 'tasks_company_agent_fk', 'offices_company_id_id_unique', 'agents_company_id_id_unique')",
        )
      ).rows.map((row) => row.conname);
      expect(names.sort()).toEqual([
        "agents_company_id_id_unique",
        "agents_company_office_fk",
        "offices_company_id_id_unique",
        "tasks_company_agent_fk",
        "tasks_company_office_fk",
      ]);
      await client.close();
    });

    it("s'arrête avec un message clair, sans rien modifier, si une ligne croise deux entreprises", async () => {
      const { client, db } = await before();
      // Ligne incohérente : tâche de l'entreprise OTHER rattachée au bureau de COMPANY (autorisé avant 0006).
      await client.exec(`
      INSERT INTO tasks (company_id, id, title, description, status, office_id, agent_id, result_truncated, created_at, updated_at)
        VALUES ('${OTHER}', '${TASK}', 'T', '', 'todo', '${OFFICE}', NULL, false, now(), now());
    `);
      await expect(migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })).rejects.toThrow(
        /entreprises/,
      );
      expect((await client.query("SELECT id FROM tasks")).rows).toEqual([{ id: TASK }]);
      await client.close();
    });
  },
);

describe(
  "migration 0008 : bureau et agent du CEO dans chaque entreprise (#87)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    const COMPANY_A = "00000000-0000-4000-8000-0000000000c1";
    const COMPANY_B = "00000000-0000-4000-8000-0000000000c2";
    const COMPANY_C = "00000000-0000-4000-8000-0000000000c3";
    const LEGACY = "00000000-0000-4000-8000-0000000000c4";
    const office = (n: number) => `00000000-0000-4000-8000-00000000010${n}`;
    const AGENT = "00000000-0000-4000-8000-0000000000a1";
    const TASK = "00000000-0000-4000-8000-000000000102";

    const insertOffices = (company: string, slots: [number, number][], first = 1) =>
      slots
        .map(
          ([x, y], index) =>
            `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
           VALUES ('${company}', '${office(first + index)}', 'B${first + index}', 'b', 3, ${x}, ${y}, 'gaming', now(), now());`,
        )
        .join("\n");

    /** Base « avant » : A (bureaux (0,0) et (1,0)), B (aucun bureau), C (un seul bureau en (3,0)), entreprise héritée. */
    async function before() {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(8) });
      await client.exec(`
      INSERT INTO companies (id, name, owner_user_id, claimed_legacy, created_at, updated_at) VALUES
        ('${COMPANY_A}', 'A', 'u1', false, '2026-01-01T00:00:00Z', now()),
        ('${COMPANY_B}', 'B', 'u2', false, '2026-01-01T00:00:00Z', now()),
        ('${COMPANY_C}', 'C', 'u3', false, '2026-01-01T00:00:00Z', now()),
        ('${LEGACY}', 'H', NULL, false, '2026-01-01T00:00:00Z', now());
      ${insertOffices(COMPANY_A, [
        [0, 0],
        [1, 0],
      ])}
      ${insertOffices(COMPANY_C, [[3, 0]], 3)}
      INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
        VALUES ('${COMPANY_A}', '${AGENT}', 'Ada', 'Dev', '', '{Read}', 'ask_always', '', '{"color":"#112233"}', '${office(1)}', now(), now());
      INSERT INTO tasks (company_id, id, title, description, status, office_id, agent_id, result_truncated, created_at, updated_at)
        VALUES ('${COMPANY_A}', '${TASK}', 'T', '', 'todo', '${office(1)}', '${AGENT}', false, now(), now());
    `);
      return { client, db };
    }

    const ceoOffices = async (client: PGlite) =>
      (
        await client.query<{ company_id: string; slot_x: number; slot_y: number }>(
          "SELECT company_id, slot_x, slot_y FROM offices WHERE kind = 'ceo' ORDER BY company_id",
        )
      ).rows;

    it("donne à chaque entreprise exactement un bureau du CEO, à un emplacement libre, sans toucher aux bureaux existants", async () => {
      const { client, db } = await before();
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      const rows = await ceoOffices(client);
      // Premier emplacement libre, voisin d'un bureau existant (même ordre que `freeSlots`) ; l'origine si l'étage est vide.
      expect(rows).toEqual([
        { company_id: COMPANY_A, slot_x: 0, slot_y: -1 },
        { company_id: COMPANY_B, slot_x: 0, slot_y: 0 },
        { company_id: COMPANY_C, slot_x: 2, slot_y: 0 },
        { company_id: LEGACY, slot_x: 0, slot_y: 0 },
      ]);
      const standard = await client.query<{ id: string; kind: string }>(
        "SELECT id, kind FROM offices WHERE kind = 'standard' ORDER BY id",
      );
      expect(standard.rows).toEqual([
        { id: office(1), kind: "standard" },
        { id: office(2), kind: "standard" },
        { id: office(3), kind: "standard" },
      ]);
      await client.close();
    });

    it("le bureau du CEO : sans projet, 6 postes, ambiance fixe, créé avec l'entreprise", async () => {
      const { client, db } = await before();
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      const { rows } = await client.query(
        "SELECT name, working_directory, seats, ambiance, created_at FROM offices WHERE kind = 'ceo' AND company_id = $1",
        [COMPANY_A],
      );
      expect(rows).toEqual([
        {
          name: "Bureau du CEO",
          working_directory: "",
          seats: 6,
          ambiance: "carpet",
          created_at: new Date("2026-01-01T00:00:00Z"),
        },
      ]);
      await client.close();
    });

    it("crée un agent CEO par entreprise, dans son bureau du CEO, sans outil ; les agents existants sont embauchés", async () => {
      const { client, db } = await before();
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      const { rows } = await client.query<{
        company_id: string;
        allowed_tools: string[];
        tool_approval: string;
        in_ceo_office: boolean;
      }>(`SELECT a.company_id, a.allowed_tools, a.tool_approval,
               (o.kind = 'ceo' AND o.company_id = a.company_id) AS in_ceo_office
          FROM agents a JOIN offices o ON o.id = a.office_id
         WHERE a.kind = 'ceo' ORDER BY a.company_id`);
      expect(rows).toEqual(
        [COMPANY_A, COMPANY_B, COMPANY_C, LEGACY].map((company) => ({
          company_id: company,
          allowed_tools: [],
          tool_approval: "ask_always",
          in_ceo_office: true,
        })),
      );
      expect(
        (await client.query("SELECT id, kind FROM agents WHERE id = $1", [AGENT])).rows,
      ).toEqual([{ id: AGENT, kind: "hired" }]);
      expect((await client.query("SELECT id, office_id FROM tasks")).rows).toEqual([
        { id: TASK, office_id: office(1) },
      ]);
      await client.close();
    });

    it("garantit un seul bureau du CEO et un seul CEO par entreprise (index partiels)", async () => {
      const { client, db } = await before();
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      await expect(
        client.query(
          `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at, kind)
         VALUES ('${COMPANY_A}', '${office(9)}', 'Autre', '', 6, 9, 9, 'carpet', now(), now(), 'ceo')`,
        ),
      ).rejects.toThrow(/offices_single_ceo/);
      await expect(
        client.query(
          `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at, kind)
         VALUES ('${COMPANY_A}', '${office(9)}', 'Bis', 'CEO', '', '{}', 'ask_always', '', '{"color":"#c9a227"}', NULL, now(), now(), 'ceo')`,
        ),
      ).rejects.toThrow(/agents_single_ceo/);
      await expect(
        client.query("UPDATE offices SET kind = 'chef' WHERE id = $1", [office(1)]),
      ).rejects.toThrow(/offices_kind_check/);
      await client.close();
    });

    it("la ligne CEO migrée est celle que fonde le domaine (engageCeo, openCeoOffice) : pas de divergence", async () => {
      const { client, db } = await before();
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      const officeRow = (
        await client.query<{
          id: string;
          name: string;
          working_directory: string;
          seats: number;
          ambiance: string;
        }>(
          "SELECT id, name, working_directory, seats, ambiance FROM offices WHERE kind = 'ceo' AND company_id = $1",
          [COMPANY_B],
        )
      ).rows[0]!;
      const agentRow = (
        await client.query<{
          name: string;
          role: string;
          system_prompt: string;
          allowed_tools: string[];
          tool_approval: string;
          model: string;
          appearance: { color: string };
          office_id: string;
        }>(
          "SELECT name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id FROM agents WHERE kind = 'ceo' AND company_id = $1",
          [COMPANY_B],
        )
      ).rows[0]!;

      const founded = openCeoOffice({ id: officeRow.id, now: 0 }, []);
      if (!founded.ok) throw new Error(founded.error.message);
      const ceo = engageCeo({ id: "ceo", now: 0 }, founded.value);
      expect(officeRow).toEqual({
        id: founded.value.id,
        name: founded.value.name,
        working_directory: founded.value.workingDirectory,
        seats: founded.value.seats,
        ambiance: founded.value.ambiance,
      });
      expect(agentRow).toEqual({
        name: ceo.name,
        role: ceo.role,
        system_prompt: ceo.systemPrompt,
        allowed_tools: ceo.allowedTools,
        tool_approval: ceo.toolApproval,
        model: ceo.model,
        appearance: ceo.appearance,
        office_id: founded.value.id,
      });
      await client.close();
    });

    it("ne crée qu'un bureau et qu'un agent du CEO par entreprise (quatre entreprises, quatre bureaux)", async () => {
      const { client, db } = await before();
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      expect((await ceoOffices(client)).length).toBe(4);
      expect(
        (await client.query("SELECT count(*)::int AS n FROM agents WHERE kind = 'ceo'")).rows,
      ).toEqual([{ n: 4 }]);
      await client.close();
    });

    it("étage plein : la migration échoue avec un message clair et rien n'est modifié (RAISE EXCEPTION)", async () => {
      const { client, db } = await before();
      // Entreprise D : les 10 201 cellules de l'étage (101 × 101) sont occupées, aucun emplacement libre.
      const FULL = "00000000-0000-4000-8000-0000000000d1";
      await client.exec(`
      INSERT INTO companies (id, name, owner_user_id, claimed_legacy, created_at, updated_at)
        VALUES ('${FULL}', 'D', 'u9', false, now(), now());
      INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
      SELECT '${FULL}', gen_random_uuid(), 'P' || x || '_' || y, 'p', 3, x, y, 'gaming', now(), now()
      FROM generate_series(-50, 50) AS x, generate_series(-50, 50) AS y;
    `);
      const failure = await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER }).catch(
        (error: Error & { cause?: Error }) => error,
      );
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error & { cause?: Error }).cause?.message).toMatch(/étage plein/);
      // Transaction annulée : ni colonne `kind`, ni bureau du CEO, ni CEO, données d'origine intactes.
      await expect(client.query("SELECT kind FROM offices")).rejects.toThrow(/kind/);
      await expect(client.query("SELECT kind FROM agents")).rejects.toThrow(/kind/);
      expect((await client.query("SELECT count(*)::int AS n FROM offices")).rows).toEqual([
        { n: 2 + 1 + 10_201 },
      ]);
      expect((await client.query("SELECT count(*)::int AS n FROM agents")).rows).toEqual([
        { n: 1 },
      ]);
      expect((await client.query("SELECT id FROM tasks")).rows).toEqual([{ id: TASK }]);
      await client.close();
    });

    it("sans entreprise, n'ajoute rien", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(8) });
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
      expect((await client.query("SELECT count(*)::int AS n FROM offices")).rows).toEqual([
        { n: 0 },
      ]);
      await client.close();
    });
  },
);

describe("schéma : workflows (#71)", () => {
  const WORKFLOW = "00000000-0000-4000-8000-0000000000f1";
  const query = (sql: string) => database.db.$client.query(sql);
  const insert = (company: string, maxLoops: number, steps = "[]") =>
    query(
      `INSERT INTO workflows (id, company_id, name, description, start_step_id, max_loops, steps, created_at, updated_at) VALUES ('${WORKFLOW}', '${company}', 'W', '', 'a', ${maxLoops}, '${steps}'::jsonb, now(), now())`,
    );

  it("accepte une limite de tours de 1 à 10 et refuse le reste (filet SQL)", async () => {
    await database.reset();
    await expect(insert(TEST_COMPANY_ID, 1)).resolves.toBeDefined();
    await query(`DELETE FROM workflows`);
    await expect(insert(TEST_COMPANY_ID, 10)).resolves.toBeDefined();
    await query(`DELETE FROM workflows`);
    await expect(insert(TEST_COMPANY_ID, 0)).rejects.toThrow();
    await expect(insert(TEST_COMPANY_ID, 11)).rejects.toThrow();
  });

  it("exige une entreprise existante (clé étrangère)", async () => {
    await database.reset();
    await expect(insert("00000000-0000-4000-8000-0000000000ee", 3)).rejects.toThrow();
  });

  it("refuse de supprimer une entreprise qui a des workflows (RESTRICT)", async () => {
    await database.reset();
    await insert(TEST_COMPANY_ID, 3);
    await expect(query(`DELETE FROM companies WHERE id = '${TEST_COMPANY_ID}'`)).rejects.toThrow();
  });

  it("applique la migration sur une base existante sans toucher aux données", async () => {
    const client = new PGlite();
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: migrationsFolderUpTo(9) });
    await client.exec(
      `INSERT INTO companies (id, name, owner_user_id, claimed_legacy, created_at, updated_at) VALUES ('${TEST_COMPANY_ID}', 'E', 'u', false, now(), now())`,
    );
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    expect((await client.query("SELECT count(*)::int AS n FROM companies")).rows).toEqual([
      { n: 1 },
    ]);
    expect((await client.query("SELECT count(*)::int AS n FROM workflows")).rows).toEqual([
      { n: 0 },
    ]);
    await client.close();
  });
});
