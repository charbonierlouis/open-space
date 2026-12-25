import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_COMPANY_A, createPgliteDatabase, insertCompany } from "./testing/test-database";
import { DrizzleOfficeRepository } from "./drizzle-repositories";

const OFFICE_ID = "00000000-0000-4000-8000-0000000000a1";
const HEAVY_PGLITE_TIMEOUT_MS = 30_000;

// Retour arrière (#439) : la base a reçu un thème que ce code ne connaît pas (contrainte élargie).
describe("bureau à l'ambiance inconnue en base", { timeout: HEAVY_PGLITE_TIMEOUT_MS }, () => {
  let database: Awaited<ReturnType<typeof createPgliteDatabase>>;
  let offices: DrizzleOfficeRepository;

  const storedAmbiance = async () =>
    (await database.db.$client.query<{ ambiance: string }>(`SELECT ambiance FROM offices`)).rows[0]
      ?.ambiance;

  beforeAll(async () => {
    database = await createPgliteDatabase();
    await database.db.$client.query(`ALTER TABLE offices DROP CONSTRAINT offices_ambiance_check`);
  }, HEAVY_PGLITE_TIMEOUT_MS);

  afterAll(() => database.close());

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await database.reset();
    await insertCompany(database.db.$client, TEST_COMPANY_A);
    await database.db.$client.query(
      `INSERT INTO offices (company_id, id, name, working_directory, seats, slot_x, slot_y, ambiance, created_at, updated_at)
       VALUES ($1, $2, 'Studio', 'p', 3, 0, 0, 'marbre', now(), now())`,
      [TEST_COMPANY_A, OFFICE_ID],
    );
    offices = new DrizzleOfficeRepository(database.db, TEST_COMPANY_A);
  });

  afterEach(() => vi.restoreAllMocks());

  const read = async () => {
    const office = await offices.get(OFFICE_ID);
    if (!office) throw new Error("bureau absent");
    return office;
  };

  it("se lit en « Parquet clair » sans réécrire la valeur", async () => {
    expect((await read()).ambiance).toBe("light_wood");
    expect(await storedAmbiance()).toBe("marbre");
  });

  it("garde sa valeur quand on modifie autre chose", async () => {
    await offices.save({ ...(await read()), name: "Atelier" });

    expect(await storedAmbiance()).toBe("marbre");
    expect((await offices.list())[0]?.name).toBe("Atelier");
  });

  it("prend l'ambiance choisie quand on la change", async () => {
    await offices.save({ ...(await read()), ambiance: "garden" });

    expect(await storedAmbiance()).toBe("garden");
  });
});
