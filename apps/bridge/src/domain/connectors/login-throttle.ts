/** Délai pendant lequel une demande de connexion répétée pour un connecteur ne rouvre pas de terminal. */
export const CONNECTOR_LOGIN_COOLDOWN_MS = 10_000;

/**
 * Anti-rafale de « Se connecter » (D6), par nom de connecteur : un terminal est déjà ouvert, ou vient
 * de l'être, tant que le délai n'est pas écoulé. Les noms dont le délai est écoulé sont oubliés
 * (mémoire bornée).
 */
export class ConnectorLoginThrottle {
  private readonly launches = new Map<string, number>();

  get size(): number {
    return this.launches.size;
  }

  /** Vrai si un nouveau terminal peut être ouvert pour ce nom à l'instant `now`. */
  allows(name: string, now: number): boolean {
    this.prune(now);
    return !this.launches.has(name);
  }

  recordLaunch(name: string, now: number): void {
    this.launches.set(name, now);
  }

  /** Oublie le dernier lancement (il a échoué : la nouvelle tentative doit pouvoir partir). */
  forget(name: string): void {
    this.launches.delete(name);
  }

  private prune(now: number): void {
    for (const [name, at] of this.launches) {
      if (now - at >= CONNECTOR_LOGIN_COOLDOWN_MS) this.launches.delete(name);
    }
  }
}
