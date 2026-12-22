import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DrizzleOrganisationUnitOfWork } from "./drizzle-unit-of-work";
import { MIGRATIONS_FOLDER, TEST_COMPANY_ID } from "./testing/test-database";

// Lignes telles qu'elles sont DÉJÀ en base (#302) : insérées en SQL brut, sans passer par le code qui
// les écrit aujourd'hui. Une évolution de `MessageProposal` ne doit jamais les rendre illisibles.

const CONVERSATION = "00000000-0000-4000-8000-0000000000c1";
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const task = {
  title: "Page FAQ",
  description: null,
  officeId: "o-1",
  agentId: "a-1",
  reason: "Ada connaît le site.",
};
const routine = {
  title: "Rapport du matin",
  description: "Résumer les ventes.",
  officeId: "o-1",
  agentId: "a-1",
  schedule: { kind: "daily", time: { hour: 8, minute: 30 } },
  timeZone: "Europe/Paris",
  reason: "Ada suit les ventes.",
};

const STORED = [
  { task, decision: { status: "pending" } },
  { task, decision: { status: "accepted", taskId: "t-1", at: 7 } },
  { task, decision: { status: "declined", at: 8 } },
  { routine, decision: { status: "pending" } },
  { routine, decision: { status: "accepted", routineId: "r-1", at: 7 } },
  { routine, decision: { status: "declined", at: 8 } },
];

describe("propositions déjà enregistrées (tâche, routine) : lecture inchangée", () => {
  const client = new PGlite();
  const db = drizzle(client);

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    await client.exec(
      `INSERT INTO companies (id, name, owner_user_id, claimed_legacy, created_at, updated_at)
       VALUES ('${TEST_COMPANY_ID}', 'E', 'u', false, now(), now());
       INSERT INTO conversations (company_id, id, last_seq, last_read_seq, summary, summarized_through, created_at, updated_at)
       VALUES ('${TEST_COMPANY_ID}', '${CONVERSATION}', ${STORED.length}, 0, '', 0, now(), now());`,
    );
    for (const [index, proposal] of STORED.entries()) {
      await client.query(
        `INSERT INTO conversation_messages (company_id, id, conversation_id, seq, author, content, proposal, created_at)
         VALUES ($1, $2, $3, $4, 'ceo', 'Je propose.', $5::jsonb, now())`,
        [TEST_COMPANY_ID, id(index + 1), CONVERSATION, index + 1, JSON.stringify(proposal)],
      );
    }
  });
  afterAll(() => client.close());

  it("chaque ligne se relit telle quelle, dans les trois états", async () => {
    const uow = new DrizzleOrganisationUnitOfWork(db, TEST_COMPANY_ID);
    const read = await uow.run((tx) =>
      Promise.all(STORED.map((_, index) => tx.conversationMessages.get(id(index + 1)))),
    );
    expect(read.map((message) => message?.proposal)).toEqual(STORED);
  });
});
