import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uid } from "../../../../testing/organisation-repository-contract";
import {
  MIGRATIONS_FOLDER,
  TEST_COMPANY_A,
  TEST_COMPANY_B,
  insertCompany,
  migrationsFolderUpTo,
  removeTemporaryMigrationFolders,
} from "./testing/test-database";

afterAll(removeTemporaryMigrationFolders);

const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

describe("migration 0031 : groupes d'agents (#413)", { timeout: HEAVY_PGLITE_TIMEOUT_MS }, () => {
  let client: PGlite;
  const insertOffice = (company: string, id: string, x: number) =>
    client.query(
      `INSERT INTO offices (id, company_id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
       VALUES ('${uid(id)}', '${company}', 'B', 'b', 3, ${x}, 0, 'light_wood', now(), now())`,
    );
  const insertAgent = (company: string, id: string, office: string) =>
    client.query(
      `INSERT INTO agents (id, company_id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
       VALUES ('${uid(id)}', '${company}', 'Ada', 'Dev', '', '{}', 'ask_always', '', '{"color":"#112233"}', '${uid(office)}', now(), now())`,
    );
  const insertGroup = (company: string, id: string, office: string, name: string) =>
    client.query(
      `INSERT INTO agent_groups (id, company_id, office_id, name, normalized_name, created_at, updated_at)
       VALUES ('${uid(id)}', '${company}', '${uid(office)}', '${name}', '${name.toLowerCase()}', now(), now())`,
    );
  const insertMember = (company: string, group: string, agent: string, position = 0) =>
    client.query(
      `INSERT INTO agent_group_members (company_id, group_id, agent_id, position)
       VALUES ('${company}', '${uid(group)}', '${uid(agent)}', ${position})`,
    );

  beforeAll(async () => {
    client = new PGlite();
    await migrate(drizzle(client), { migrationsFolder: migrationsFolderUpTo(31) });
    await insertCompany(client, TEST_COMPANY_A);
    await insertCompany(client, TEST_COMPANY_B);
    await insertOffice(TEST_COMPANY_A, "office-a", 0);
    await insertOffice(TEST_COMPANY_B, "office-b", 0);
    await insertAgent(TEST_COMPANY_A, "agent-a", "office-a");
    await insertAgent(TEST_COMPANY_B, "agent-b", "office-b");
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
    await insertGroup(TEST_COMPANY_A, "group-a", "office-a", "Devs");
  }, HEAVY_PGLITE_TIMEOUT_MS);

  afterAll(() => client.close());

  it("les bureaux et agents existants sont intacts", async () => {
    const { rows } = await client.query("SELECT id FROM agents ORDER BY id");
    expect(rows).toEqual([{ id: uid("agent-a") }, { id: uid("agent-b") }]);
  });

  it("refuse un groupe dans le bureau d'une autre entreprise", async () => {
    await expect(insertGroup(TEST_COMPANY_A, "group-x", "office-b", "X")).rejects.toThrow();
  });

  it("refuse un membre, ou un groupe, d'une autre entreprise", async () => {
    await expect(insertMember(TEST_COMPANY_A, "group-a", "agent-b")).rejects.toThrow();
    await expect(insertMember(TEST_COMPANY_B, "group-a", "agent-b")).rejects.toThrow();
  });

  it("refuse deux groupes du même nom dans un bureau, et deux fois le même membre", async () => {
    await expect(insertGroup(TEST_COMPANY_A, "group-y", "office-a", "DEVS")).rejects.toThrow();
    await insertMember(TEST_COMPANY_A, "group-a", "agent-a");
    await expect(insertMember(TEST_COMPANY_A, "group-a", "agent-a", 1)).rejects.toThrow();
  });
});
