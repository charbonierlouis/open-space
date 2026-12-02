import type { WelcomeMemory } from "../features/organisation/application/welcome-memory";

/** Double du port `WelcomeMemory` : identifiants d'entreprise dont l'annonce est faite. */
export class InMemoryWelcomeMemory implements WelcomeMemory {
  readonly announced = new Set<string>();

  wasAnnounced(companyId: string): boolean {
    return this.announced.has(companyId);
  }

  markAnnounced(companyId: string): void {
    this.announced.add(companyId);
  }
}
