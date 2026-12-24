import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_A,
  TEST_COMPANY_B,
  insertCompany,
} from "./testing/test-database";

const OFFICE = "00000000-0000-4000-8000-000000000001";
const AGENT = "00000000-0000-4000-8000-000000000002";

const conversation = (id: number, company = TEST_COMPANY_A, ended = false) =>
  `INSERT INTO agent_conversations (company_id, id, agent_id, ended_at, created_at, updated_at)
   VALUES ('${company}', '00000000-0000-4000-8000-0000000000d${id}', '${AGENT}', ${ended ? "now()" : "NULL"}, now(), now())`;

const message = (author: string) =>
  `INSERT INTO agent_conversation_messages (company_id, id, conversation_id, seq, author, content, created_at)
   VALUES ('${TEST_COMPANY_A}', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000d1', 1, '${author}', 'x', now())`;

async function migrated() {
  const client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
  await insertCompany(client, TEST_COMPANY_A);
  await insertCompany(client, TEST_COMPANY_B);
  await client.exec(`
    INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
      VALUES ('${TEST_COMPANY_A}', '${OFFICE}', 'Studio', 'studio', 4, 0, 0, 'garden', now(), now());
    INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, kind, created_at, updated_at)
      VALUES ('${TEST_COMPANY_A}', '${AGENT}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '{"color":"#fff"}', '${OFFICE}', 'hired', now(), now());
  `);
  return client;
}

describe("schéma des conversations avec un agent (#403)", { timeout: 60_000 }, () => {
  it("une seule conversation ouverte par agent, isolée par entreprise, effacée avec l'agent", async () => {
    const client = await migrated();
    await client.exec(conversation(1));
    await client.exec(conversation(2, TEST_COMPANY_A, true));
    await client.exec(message("agent"));
    await expect(client.exec(conversation(3))).rejects.toThrow("agent_conversations_one_active");
    await expect(client.exec(conversation(4, TEST_COMPANY_B))).rejects.toThrow("foreign key");
    await expect(client.exec(message("ceo"))).rejects.toThrow();

    await client.exec(`DELETE FROM agents WHERE id = '${AGENT}'`);

    expect((await client.query("SELECT * FROM agent_conversations")).rows).toEqual([]);
    expect((await client.query("SELECT * FROM agent_conversation_messages")).rows).toEqual([]);
    await client.close();
  });
});
