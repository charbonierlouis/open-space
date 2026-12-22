import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { uid } from "../../../../testing/organisation-repository-contract";
import {
  agentFixture,
  officeFixture,
  routineFixture,
  taskFixture,
  workflowRunFixture,
} from "../../../../testing/organisation-fixtures";
import { GetRoutineHistory } from "../../application/get-routine-history";
import { DrizzleOrganisationUnitOfWork } from "./drizzle-unit-of-work";
import { TEST_COMPANY_ID, createPgliteDatabase } from "./testing/test-database";

// Historique d'une routine workflow (#312) sur le vrai schéma : les exécutions de toute la page se
// lisent en une seule requête, quel que soit le nombre de lignes.

let database: Awaited<ReturnType<typeof createPgliteDatabase>>;
beforeAll(async () => {
  database = await createPgliteDatabase();
  await database.reset();
}, 60_000);
afterAll(() => database.close());

it("20 exécutions : une seule requête sur les exécutions de workflow", async () => {
  const queries: string[] = [];
  const db = drizzle(database.db.$client, {
    logger: { logQuery: (query) => queries.push(query) },
  });
  const uow = new DrizzleOrganisationUnitOfWork(db, TEST_COMPANY_ID);
  await uow.run(async (tx) => {
    await tx.offices.save(officeFixture({ id: uid("office-1") }));
    await tx.agents.save(agentFixture({ id: uid("agent-1"), officeId: uid("office-1") }));
    await tx.routines.save(
      routineFixture({
        id: uid("routine-1"),
        officeId: uid("office-1"),
        assignee: { kind: "workflow", workflowId: "wf" },
      }),
    );
    for (let index = 1; index <= 20; index += 1) {
      const taskId = uid(`task-${index}`);
      await tx.tasks.save(
        taskFixture({
          id: taskId,
          officeId: uid("office-1"),
          agentId: uid("agent-1"),
          status: "review",
          routine: { routineId: uid("routine-1"), dueAt: index * 1000, manual: false },
        }),
      );
      await tx.workflowRuns.save(
        workflowRunFixture({ id: uid(`run-${index}`), taskId, status: "completed" }),
      );
    }
  });
  queries.length = 0;

  const history = await new GetRoutineHistory(uow).execute(uid("routine-1"), 20);

  const entries = history.ok ? history.value : [];
  expect(entries).toHaveLength(20);
  for (const entry of entries) {
    expect(entry).toMatchObject({ workflowProgress: { status: "done", stepCount: 3 } });
  }
  expect(queries.filter((query) => query.includes('from "workflow_runs"'))).toHaveLength(1);
});
