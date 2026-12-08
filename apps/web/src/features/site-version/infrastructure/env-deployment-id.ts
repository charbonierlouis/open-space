/**
 * Identifiant du déploiement en cours : `VERCEL_DEPLOYMENT_ID` (Vercel), sinon `NEXT_DEPLOYMENT_ID`.
 * Même source que `deploymentId` de `next.config.ts` ; `null` en développement.
 */
export function deploymentIdFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  return env.VERCEL_DEPLOYMENT_ID || env.NEXT_DEPLOYMENT_ID || null;
}
