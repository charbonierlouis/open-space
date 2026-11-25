import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

/**
 * Type commun des deux drivers (node-postgres en production, PGlite en test) : les dépôts
 * n'utilisent que le constructeur de requêtes, jamais de fonction propre à un driver.
 */
export type Database = PgDatabase<PgQueryResultHKT>;
