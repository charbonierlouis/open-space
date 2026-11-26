import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describeOrganisationRepositoryContract } from "../../../../testing/organisation-repository-contract";
import { ApplyTaskLifecycleEvent } from "../../application/apply-task-lifecycle-event";
import { CreateTask } from "../../application/create-task";
import { HireAgent } from "../../application/hire-agent";
import { OpenOffice } from "../../application/open-office";
import { SlotTakenError } from "../../application/ports";
import { MoveAgent } from "../../application/move-agent";
import { SeedOrganisation } from "../../application/seed-organisation";
import { UpdateOffice } from "../../application/update-office";
import type { AgentDraft } from "../../domain/agent";
import { openOffice } from "../../domain/office";
import type { Result } from "../../domain/result";
import { CryptoIdGenerator } from "../system/crypto-id-generator";
import { SystemClock } from "../system/system-clock";
import { DrizzleOrganisationUnitOfWork } from "./drizzle-unit-of-work";
import { MIGRATIONS_FOLDER, TABLES } from "./testing/test-database";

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
    await pool.end();
  });

  describeOrganisationRepositoryContract("Drizzle/Postgres réel", async () => {
    await pool.query(`TRUNCATE ${TABLES.join(", ")}`);
    return new DrizzleOrganisationUnitOfWork(drizzle(pool));
  });

  describe("concurrence : les vrais cas d'usage en parallèle (verrous FOR UPDATE)", () => {
    const ROUNDS = 5;
    const draft: AgentDraft = {
      name: "Ada",
      role: "Développeuse",
      systemPrompt: "",
      allowedTools: ["Read"],
      toolApproval: "ask_always",
      model: "",
      appearance: { color: "#112233" },
    };

    const setup = async () => {
      await pool.query(`TRUNCATE ${TABLES.join(", ")}`);
      const uow = new DrizzleOrganisationUnitOfWork(drizzle(pool));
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
        const [updated, started] = await Promise.all([
          update.execute(officeId, { workingDirectory: "autre" }),
          apply.execute({ type: "started", taskId: task.value.id, agentId: agent.value.id }),
        ]);
        expect(started).toEqual({ ok: true, value: { outcome: "applied" } });
        expect(updated).toMatchObject({ ok: false, error: { code: "task_in_progress" } });
        expect(await workingDirectory(officeId)).toBe("dossier");
        const status = await pool.query("SELECT status FROM tasks WHERE id = $1", [task.value.id]);
        expect(status.rows[0].status).toBe("in_progress");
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
      const repository = new DrizzleOrganisationUnitOfWork(drizzle(pool));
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

    it("deux SeedOrganisation concurrents : un seul bureau, trois agents (verrou consultatif)", async () => {
      const { deps } = await setup();
      const seed = () =>
        new SeedOrganisation(
          new DrizzleOrganisationUnitOfWork(drizzle(pool)),
          new OpenOffice(...deps),
          new HireAgent(...deps),
        );
      for (let round = 0; round < ROUNDS; round += 1) {
        await pool.query(`TRUNCATE ${TABLES.join(", ")}`);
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
        new DrizzleOrganisationUnitOfWork(drizzle(pool)),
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
