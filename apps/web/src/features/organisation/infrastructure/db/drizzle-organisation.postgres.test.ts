import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describeOrganisationRepositoryContract } from "../../../../testing/organisation-repository-contract";
import { HireAgent } from "../../application/hire-agent";
import { OpenOffice } from "../../application/open-office";
import { MoveAgent } from "../../application/move-agent";
import { UpdateOffice } from "../../application/update-office";
import type { AgentDraft } from "../../domain/agent";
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
      return {
        deps,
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
  });
});
