/** D'où vient l'identité de la requête (voir `chooseCurrentUserSource`). */
export type CurrentUserSource = "clerk" | "dev-user" | "none";

/**
 * Choisit la source d'identité selon l'environnement (fonction pure, testée) :
 * - `CLERK_SECRET_KEY` définie : Clerk (production, développement avec Clerk) ;
 * - sinon `OPEN_SPACE_DEV_USER_ID` définie, hors production et hors Vercel : un utilisateur fixe,
 *   pour développer sans compte Clerk ;
 * - sinon personne : fail-closed, toute route répond 401 (CI, `next build`, tests).
 */
export function chooseCurrentUserSource(
  env: Readonly<Record<string, string | undefined>>,
): CurrentUserSource {
  if (env.CLERK_SECRET_KEY) return "clerk";
  const devUser = env.OPEN_SPACE_DEV_USER_ID;
  if (devUser && env.NODE_ENV !== "production" && env.VERCEL === undefined) return "dev-user";
  return "none";
}
