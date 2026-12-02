import type { GuardOptions } from "./guards";

/** D'où vient l'identité de la requête (voir `chooseCurrentUserSource`). */
export type CurrentUserSource = "clerk" | "dev-user" | "none";

/**
 * Choisit la source d'identité selon l'environnement (fonction pure, testée) :
 * - `CLERK_SECRET_KEY` ET `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` définies : Clerk (production,
 *   développement avec Clerk) ;
 * - une seule des deux : configuration incomplète, personne (fail-closed, pas de repli sur
 *   l'utilisateur de développement) ;
 * - sinon `OPEN_SPACE_DEV_USER_ID` définie, hors production et hors Vercel : un utilisateur fixe,
 *   pour développer sans compte Clerk ;
 * - sinon personne : fail-closed, toute route répond 401 (CI, `next build`, tests).
 */
export function chooseCurrentUserSource(
  env: Readonly<Record<string, string | undefined>>,
): CurrentUserSource {
  const secret = Boolean(env.CLERK_SECRET_KEY);
  const publishable = Boolean(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
  if (secret && publishable) return "clerk";
  if (secret || publishable) return "none";
  const devUser = env.OPEN_SPACE_DEV_USER_ID;
  if (devUser && env.NODE_ENV !== "production" && env.VERCEL === undefined) return "dev-user";
  return "none";
}

/**
 * Options de la garde d'API, dérivées de la même source d'identité : l'API n'est ouverte (hôtes non
 * locaux, Vercel) que si Clerk est complètement configuré, jamais sur une configuration partielle.
 */
export function guardOptionsFor(env: Readonly<Record<string, string | undefined>>): GuardOptions {
  return {
    vercel: env.VERCEL !== undefined,
    authenticated: chooseCurrentUserSource(env) === "clerk",
    allowedOrigins: parseAllowedOrigins(env.OPEN_SPACE_ALLOWED_ORIGINS),
  };
}

/**
 * `OPEN_SPACE_ALLOWED_ORIGINS` : origines `http(s)://hôte[:port]` séparées par des virgules,
 * ramenées à leur forme normalisée. Tout le reste (joker, « null », sans schéma, autre schéma) est
 * ignoré : la liste ne peut que restreindre ce qu'on y met explicitement.
 */
function parseAllowedOrigins(value: string | undefined): string[] {
  return (value ?? "").split(",").flatMap((entry) => {
    try {
      const url = new URL(entry.trim());
      return url.protocol === "http:" || url.protocol === "https:" ? [url.origin] : [];
    } catch {
      return [];
    }
  });
}

/**
 * Les données existantes (entreprise héritée) ne vont qu'à un vrai compte Clerk : l'utilisateur de
 * développement reçoit sa propre entreprise (voir `ResolveCompanyPolicy`).
 */
export function mayClaimLegacyCompany(env: Readonly<Record<string, string | undefined>>): boolean {
  return chooseCurrentUserSource(env) === "clerk";
}
