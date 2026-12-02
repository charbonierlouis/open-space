import { chooseCurrentUserSource } from "@/features/organisation/interface/http/current-user-source";

/**
 * Comment l'interface obtient la connexion, selon l'environnement (fonction pure, testée) :
 * - `clerk` : les deux clés Clerk sont configurées (comptes, pages de connexion, protection) ;
 * - `dev-user` : développement sans Clerk (`OPEN_SPACE_DEV_USER_ID`, hors production et Vercel) ;
 * - `unconfigured` : ni l'un ni l'autre (CI, `next build`, déploiement sans clés) : l'application
 *   ne montre aucune donnée et la page de connexion explique quoi configurer.
 *
 * Cohérent avec le choix du serveur (`chooseCurrentUserSource`) : la clé secrète seule, sans clé
 * publique, est une configuration incomplète (`unconfigured`), jamais un accès sans connexion.
 */
export type AuthMode = "clerk" | "dev-user" | "unconfigured";

type Env = Readonly<Record<string, string | undefined>>;

export function chooseAuthMode(env: Env): AuthMode {
  const source = chooseCurrentUserSource(env);
  if (source === "dev-user") return "dev-user";
  if (source === "clerk" && env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) return "clerk";
  return "unconfigured";
}

/** Clés Clerk absentes, pour que la page « Configurez Clerk » dise quoi renseigner. */
export function missingClerkKeys(env: Env): string[] {
  return ["CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"].filter((name) => !env[name]);
}
