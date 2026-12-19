/** Délai pendant lequel une demande de connexion répétée ne rouvre pas de terminal. */
export const CLAUDE_LOGIN_COOLDOWN_MS = 10_000;

/**
 * Anti-rafale de la connexion à Claude (#216) : un terminal est déjà ouvert, ou vient de l'être, tant
 * que le délai n'est pas écoulé. Évite qu'un clic répété ou un onglet bavard empile des fenêtres.
 */
export class ClaudeLoginThrottle {
  private lastLaunchAt: number | undefined;

  /** Vrai si un nouveau terminal peut être ouvert à l'instant `now`. */
  allows(now: number): boolean {
    return this.lastLaunchAt === undefined || now - this.lastLaunchAt >= CLAUDE_LOGIN_COOLDOWN_MS;
  }

  recordLaunch(now: number): void {
    this.lastLaunchAt = now;
  }

  /** Oublie le dernier lancement (il a échoué : la nouvelle tentative doit pouvoir partir). */
  forget(): void {
    this.lastLaunchAt = undefined;
  }
}
