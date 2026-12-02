import type {
  CurrentUser,
  CurrentUserProvider,
} from "@/features/organisation/application/current-user";

/** Port d'identité de test : l'utilisateur courant se choisit à la main (`signIn` / `signOut`). */
export class FakeCurrentUserProvider implements CurrentUserProvider {
  private user: CurrentUser | null;

  constructor(userId: string | null = null) {
    this.user = userId === null ? null : { userId };
  }

  signIn(userId: string): void {
    this.user = { userId };
  }

  signOut(): void {
    this.user = null;
  }

  async current(): Promise<CurrentUser | null> {
    return this.user;
  }
}
