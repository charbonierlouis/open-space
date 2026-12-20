/** Délai pendant lequel une demande de connexion répétée pour un connecteur ne rouvre pas de terminal. */
export const CONNECTOR_LOGIN_COOLDOWN_MS = 10_000;

/** Sans fermeture signalée, un terminal de connexion est tenu pour fermé après ce délai. */
export const CONNECTOR_LOGIN_TERMINAL_MAX_MS = 60_000;

/**
 * Anti-rafale de « Se connecter » (D6), par nom de connecteur : un terminal est déjà ouvert, ou vient
 * de l'être, tant que le délai n'est pas écoulé. Les noms dont le délai est écoulé sont oubliés
 * (mémoire bornée). Plafond global : un seul terminal de connexion ouvert à la fois, tous noms
 * confondus, jusqu'à sa fermeture (`release`) ou, faute de signal, au délai maximal.
 */
export class ConnectorLoginThrottle {
  private readonly launches = new Map<string, number>();
  private terminalOpenedAt: number | undefined;

  get size(): number {
    return this.launches.size;
  }

  /** Vrai si un nouveau terminal peut être ouvert pour ce nom à l'instant `now`. */
  allows(name: string, now: number): boolean {
    this.prune(now);
    return !this.launches.has(name);
  }

  /** Vrai si un terminal de connexion (quel que soit le connecteur) est encore ouvert. */
  terminalOpen(now: number): boolean {
    return (
      this.terminalOpenedAt !== undefined &&
      now - this.terminalOpenedAt < CONNECTOR_LOGIN_TERMINAL_MAX_MS
    );
  }

  recordLaunch(name: string, now: number): void {
    this.launches.set(name, now);
    this.terminalOpenedAt = now;
  }

  /** Le terminal ouvert s'est fermé : un autre connecteur peut en ouvrir un. */
  release(): void {
    this.terminalOpenedAt = undefined;
  }

  /** Oublie le dernier lancement (il a échoué : la nouvelle tentative doit pouvoir partir). */
  forget(name: string): void {
    this.launches.delete(name);
    this.release();
  }

  private prune(now: number): void {
    for (const [name, at] of this.launches) {
      if (now - at >= CONNECTOR_LOGIN_COOLDOWN_MS) this.launches.delete(name);
    }
  }
}
