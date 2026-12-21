import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DrizzleOrganisationUnitOfWork } from "./drizzle-unit-of-work";
import { TEST_COMPANY_ID, createPgliteDatabase } from "./testing/test-database";

// Données SANS migration (#290, D8) : les lignes laissées par l'ancien modèle de connecteurs
// (`company_tools.kind = 'connector'`, `agents.connector_levels`, identifiants de connecteurs dans
// `tool_access`) restent en base, intactes, mais n'apparaissent plus nulle part et ne sont plus écrites.

const HEAVY_PGLITE_TIMEOUT_MS = 30_000;
const AGENT = "00000000-0000-4000-8000-0000000000a1";

let database: Awaited<ReturnType<typeof createPgliteDatabase>>;

beforeAll(async () => {
  database = await createPgliteDatabase();
}, HEAVY_PGLITE_TIMEOUT_MS);

afterAll(async () => {
  await database.close();
});

async function seed() {
  await database.reset();
  const client = database.db.$client;
  await client.exec(`
    INSERT INTO company_tools (company_id, id, kind, name, transport, url)
      VALUES ('${TEST_COMPANY_ID}', 'docs', 'connector', 'Docs', 'http', 'https://docs.example.com/mcp');
    INSERT INTO company_tools (company_id, id, kind, name, path)
      VALUES ('${TEST_COMPANY_ID}', 'mon-plugin', 'plugin', 'Mon plugin', 'plugins/mon-plugin');
    INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, connector_levels, tool_access, created_at, updated_at)
      VALUES ('${TEST_COMPANY_ID}', '${AGENT}', 'Ada', 'Dev', '', ARRAY['Read'], 'ask_always', '', '{"color":"#112233"}'::jsonb, NULL, '{"docs":"auto"}'::jsonb, '{"mode":"explicit","toolIds":["docs","mon-plugin"]}'::jsonb, now(), now());
  `);
  return new DrizzleOrganisationUnitOfWork(database.db, TEST_COMPANY_ID);
}

describe(
  "lignes de connecteurs héritées, ignorées à la lecture (#290)",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("la liste des outils de l'entreprise n'inclut pas la ligne connecteur", async () => {
      const uow = await seed();
      const tools = await uow.run((tx) => tx.tools.list());
      expect(tools.map((tool) => tool.id)).toEqual(["mon-plugin"]);
    });

    it("la ligne connecteur est introuvable par son identifiant", async () => {
      const uow = await seed();
      expect(await uow.run((tx) => tx.tools.get("docs"))).toBeNull();
      expect(await uow.run((tx) => tx.tools.get("mon-plugin"))).toMatchObject({ kind: "plugin" });
    });

    it("les outils effectifs de l'agent ne contiennent jamais le connecteur, malgré son identifiant dans tool_access", async () => {
      const uow = await seed();
      const { agent, tools } = await uow.run(async (tx) => ({
        agent: await tx.agents.get(AGENT),
        tools: await tx.tools.list(),
      }));
      expect(agent?.toolAccess).toEqual({ mode: "explicit", toolIds: ["docs", "mon-plugin"] });
      const { effectiveTools } = await import("../../domain/tool-access");
      expect(effectiveTools(tools, null, agent!).map((tool) => tool.id)).toEqual(["mon-plugin"]);
    });

    it("l'agent lu n'a aucun niveau de connecteur", async () => {
      const uow = await seed();
      const agent = await uow.run((tx) => tx.agents.get(AGENT));
      expect(agent).not.toHaveProperty("connectorLevels");
    });

    it("enregistrer l'agent n'écrit plus connector_levels (la colonne reste intacte)", async () => {
      const uow = await seed();
      await uow.run(async (tx) => {
        const agent = await tx.agents.getForUpdate(AGENT);
        await tx.agents.save({ ...agent!, name: "Ada L." });
      });
      const { rows } = await database.db.$client.query<{ name: string; connector_levels: unknown }>(
        "SELECT name, connector_levels FROM agents",
      );
      expect(rows).toEqual([{ name: "Ada L.", connector_levels: { docs: "auto" } }]);
    });

    it("supprimer un outil et en ajouter un autre ne ressuscite pas la ligne connecteur", async () => {
      const uow = await seed();
      await uow.run((tx) => tx.tools.delete("mon-plugin"));
      expect(await uow.run((tx) => tx.tools.list())).toEqual([]);
    });
  },
);
