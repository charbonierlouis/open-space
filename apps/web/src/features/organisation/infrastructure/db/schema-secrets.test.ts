import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { TOOL_FIELDS } from "../../domain/tool";
import * as schema from "./schema";

// Aucun secret dans le schéma (#116) : ni colonne `token`, `api_key`, `headers`, `env`, `password`…
// Les secrets d'un connecteur restent sur l'ordinateur de l'utilisateur, jamais en base.

const SECRET_WORDS = [
  "token",
  "tokens",
  "secret",
  "secrets",
  "password",
  "passwd",
  "pwd",
  "apikey",
  "key",
  "keys",
  "header",
  "headers",
  "env",
  "environment",
  "credential",
  "credentials",
  "bearer",
  "authorization",
  "auth",
  "cookie",
];

/**
 * Exception unique, justifiée : `rate_limit_windows.key` est la clé d'un compteur (« classe:utilisateur »),
 * pas un secret. Toute autre colonne nommée ainsi fait échouer le test.
 */
const ALLOWED: Readonly<Record<string, readonly string[]>> = { rate_limit_windows: ["key"] };

/** Segments d'un nom de colonne : `api_key` → `api`, `key`, `apikey`. */
function words(column: string): string[] {
  const parts = column.toLowerCase().split("_");
  return [...parts, parts.join("")];
}

const isTable = (value: unknown): value is PgTable =>
  typeof value === "object" && value !== null && "getSQL" in value;
const tables: PgTable[] = Object.values(schema).filter(isTable);

describe("schéma Postgres : aucun champ secret", () => {
  it("parcourt toutes les tables du schéma", () => {
    expect(tables.length).toBeGreaterThanOrEqual(9);
    expect(tables.map((table) => getTableConfig(table).name)).toContain("company_tools");
  });

  it.each(tables.map((table) => [getTableConfig(table).name, table] as const))(
    "table %s : aucun nom de colonne de secret",
    (name, table) => {
      const columns = getTableConfig(table).columns.map((column) => column.name);
      for (const column of columns.filter((c) => !ALLOWED[name]?.includes(c))) {
        const hits = words(column).filter((word) => SECRET_WORDS.includes(word));
        expect(hits, `colonne « ${column} »`).toEqual([]);
      }
    },
  );

  it("la table des outils n'a que les champs d'un outil, son entreprise et les colonnes héritées des connecteurs (#290, sans migration)", () => {
    const columns = getTableConfig(schema.companyTools).columns.map((column) => column.name);
    expect(columns.sort()).toEqual(
      ["company_id", ...TOOL_FIELDS, "transport", "url", "command"].sort(),
    );
  });

  it("les accès des bureaux et des agents sont une colonne jsonb d'identifiants, par défaut inherit", () => {
    for (const table of [schema.offices, schema.agents]) {
      const column = getTableConfig(table).columns.find((c) => c.name === "tool_access");
      expect(column?.getSQLType()).toBe("jsonb");
      expect(column?.notNull).toBe(true);
      expect(column?.default).toEqual({ mode: "inherit" });
    }
  });
});
