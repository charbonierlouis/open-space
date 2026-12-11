import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, describe, expect, it } from "vitest";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_A,
  TEST_COMPANY_B,
  TEST_COMPANY_ID,
  insertCompany,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

afterAll(removeTemporaryMigrationFolders);

// Rejouer les migrations dans PGlite est lent sur un poste chargé.
const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

const OFFICE = "00000000-0000-4000-8000-000000000001";
const TASK = "00000000-0000-4000-8000-000000000003";
const CONVERSATION = "00000000-0000-4000-8000-0000000000d1";
const OTHER_CONVERSATION = "00000000-0000-4000-8000-0000000000d2";
const MESSAGE = "00000000-0000-4000-8000-0000000000e1";

describe(
  "migration 0018 : discussion avec le CEO (#126)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("ajoute les tables sans toucher aux données existantes", async () => {
      const client = new PGlite();
      const db = drizzle(client);
      // Base « avant » : les 18 premières migrations (0000 à 0017).
      await migrate(db, { migrationsFolder: migrationsFolderUpTo(18) });
      await insertCompany(client, TEST_COMPANY_ID);
      await client.exec(`
      INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${OFFICE}', 'Studio', 'studio', 4, 0, 0, 'garden', now(), now());
      INSERT INTO tasks (company_id, id, title, description, status, office_id, result_truncated, created_at, updated_at)
        VALUES ('${TEST_COMPANY_ID}', '${TASK}', 'Ancienne tâche', '', 'todo', '${OFFICE}', false, now(), now());
    `);

      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

      expect((await client.query("SELECT title FROM tasks")).rows).toEqual([
        { title: "Ancienne tâche" },
      ]);
      expect((await client.query("SELECT * FROM conversations")).rows).toEqual([]);
      expect((await client.query("SELECT * FROM conversation_messages")).rows).toEqual([]);
      await client.close();
    });

    describe("schéma (filets SQL)", () => {
      async function migrated() {
        const client = new PGlite();
        await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
        await insertCompany(client, TEST_COMPANY_A);
        await insertCompany(client, TEST_COMPANY_B);
        return client;
      }

      const insertConversation = (
        override: {
          id?: string;
          company?: string;
          endedAt?: string | null;
          lastSeq?: number;
          lastReadSeq?: number;
          summarizedThrough?: number;
        } = {},
      ) => {
        const {
          id = CONVERSATION,
          company = TEST_COMPANY_A,
          endedAt = null,
          lastSeq = 0,
          lastReadSeq = 0,
          summarizedThrough = 0,
        } = override;
        return `INSERT INTO conversations (id, company_id, created_at, updated_at, ended_at, last_seq, last_read_seq, summary, summarized_through)
        VALUES ('${id}', '${company}', now(), now(), ${endedAt === null ? "NULL" : `'${endedAt}'`}, ${lastSeq}, ${lastReadSeq}, '', ${summarizedThrough})`;
      };

      const insertMessage = (
        override: {
          id?: string;
          company?: string;
          conversation?: string;
          seq?: number;
          author?: string;
          proposal?: string | null;
        } = {},
      ) => {
        const {
          id = MESSAGE,
          company = TEST_COMPANY_A,
          conversation = CONVERSATION,
          seq = 1,
          author = "user",
          proposal = null,
        } = override;
        return `INSERT INTO conversation_messages (id, company_id, conversation_id, seq, author, content, proposal, created_at)
        VALUES ('${id}', '${company}', '${conversation}', ${seq}, '${author}', 'Bonjour', ${proposal === null ? "NULL" : `'${proposal}'::jsonb`}, now())`;
      };

      it("au plus une conversation ouverte par entreprise, plusieurs terminées", async () => {
        const client = await migrated();
        await client.exec(insertConversation());
        await expect(client.exec(insertConversation({ id: OTHER_CONVERSATION }))).rejects.toThrow();
        // Une autre entreprise a sa propre conversation ouverte.
        await client.exec(insertConversation({ id: OTHER_CONVERSATION, company: TEST_COMPANY_B }));
        await client.exec(
          "UPDATE conversations SET ended_at = now() WHERE id = '" + CONVERSATION + "'",
        );
        await client.exec(
          insertConversation({
            id: "00000000-0000-4000-8000-0000000000d3",
            endedAt: "2026-01-01T00:00:00Z",
          }),
        );
        await client.close();
      });

      it("refuse des repères incohérents (lu ou résumé au-delà du dernier message)", async () => {
        const client = await migrated();
        await expect(
          client.exec(insertConversation({ lastSeq: 2, lastReadSeq: 3 })),
        ).rejects.toThrow();
        await expect(
          client.exec(insertConversation({ lastSeq: 2, summarizedThrough: 3 })),
        ).rejects.toThrow();
        await expect(client.exec(insertConversation({ lastSeq: -1 }))).rejects.toThrow();
        await client.exec(insertConversation({ lastSeq: 3, lastReadSeq: 3, summarizedThrough: 1 }));
        await client.close();
      });

      it("un numéro d'ordre n'existe qu'une fois par conversation, et commence à 1", async () => {
        const client = await migrated();
        await client.exec(insertConversation({ lastSeq: 2 }));
        await client.exec(insertMessage({ seq: 1 }));
        await expect(
          client.exec(insertMessage({ id: "00000000-0000-4000-8000-0000000000e2", seq: 1 })),
        ).rejects.toThrow();
        await expect(
          client.exec(insertMessage({ id: "00000000-0000-4000-8000-0000000000e3", seq: 0 })),
        ).rejects.toThrow();
        await client.exec(insertMessage({ id: "00000000-0000-4000-8000-0000000000e2", seq: 2 }));
        await client.close();
      });

      it("l'auteur est l'utilisateur ou le CEO, et seul le CEO propose une tâche", async () => {
        const client = await migrated();
        await client.exec(insertConversation({ lastSeq: 3 }));
        await expect(client.exec(insertMessage({ author: "robot" }))).rejects.toThrow();
        const proposal = '{"task":{"title":"T"},"decision":{"status":"pending"}}';
        await expect(client.exec(insertMessage({ author: "user", proposal }))).rejects.toThrow();
        await client.exec(insertMessage({ author: "ceo", proposal }));
        await client.close();
      });

      it("un message ne se rattache qu'à une conversation de SA entreprise (clé composite, #123)", async () => {
        const client = await migrated();
        await client.exec(insertConversation());
        await expect(client.exec(insertMessage({ company: TEST_COMPANY_B }))).rejects.toThrow();
        await expect(
          client.exec(insertMessage({ conversation: OTHER_CONVERSATION })),
        ).rejects.toThrow();
        await client.close();
      });

      it("une entreprise qui a une discussion ne peut pas être supprimée en cascade (restrict)", async () => {
        const client = await migrated();
        await client.exec(insertConversation());
        await expect(
          client.exec(`DELETE FROM companies WHERE id = '${TEST_COMPANY_A}'`),
        ).rejects.toThrow();
        await client.close();
      });
    });
  },
);
