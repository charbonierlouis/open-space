import type { CurrentUser, CurrentUserProvider } from "../../application/current-user";

/** Résultat minimal de `auth()` de `@clerk/nextjs/server` : seul l'identifiant nous intéresse. */
export interface SessionAuth {
  readonly userId: string | null;
}

/**
 * Adapter Clerk : l'utilisateur de la session en cours. La fonction qui lit la session (`auth()`
 * de `@clerk/nextjs/server`) est injectée par la racine de composition : cet adapter ne dépend pas
 * du SDK (donc testable, et remplaçable). Une panne de Clerk remonte telle quelle (500) : jamais
 * de session présumée.
 */
export class ClerkCurrentUserProvider implements CurrentUserProvider {
  constructor(private readonly getAuth: () => Promise<SessionAuth>) {}

  async current(): Promise<CurrentUser | null> {
    const { userId } = await this.getAuth();
    return userId ? { userId } : null;
  }
}

/** Personne n'est connecté : tout est refusé (401). Défaut sûr sans Clerk (CI, build, test). */
export class NoSessionCurrentUserProvider implements CurrentUserProvider {
  async current(): Promise<CurrentUser | null> {
    return null;
  }
}

/** Utilisateur fixe, pour le développement local sans Clerk (jamais en production, voir la racine de composition). */
export class StaticCurrentUserProvider implements CurrentUserProvider {
  constructor(private readonly userId: string) {}

  async current(): Promise<CurrentUser | null> {
    return { userId: this.userId };
  }
}
