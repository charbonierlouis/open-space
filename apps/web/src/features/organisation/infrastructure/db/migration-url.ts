/**
 * Adresse utilisée par drizzle-kit (`db:migrate`, #141) : la connexion directe (non poolée) si elle
 * est définie, sinon `DATABASE_URL`. Une valeur blanche compte comme absente.
 */
export function migrationUrl(env: Readonly<Record<string, string | undefined>>): string {
  const direct = env.DATABASE_URL_UNPOOLED?.trim();
  if (direct) return direct;
  return env.DATABASE_URL?.trim() ?? "";
}
