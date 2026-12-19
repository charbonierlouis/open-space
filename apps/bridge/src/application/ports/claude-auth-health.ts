/**
 * Santé de l'authentification Claude (#216) : les cas d'usage qui lancent une session signalent
 * qu'elle a été refusée (`not_signed_in`) ou qu'elle a abouti.
 */
export interface ClaudeAuthHealth {
  /** Une session a échoué faute d'identifiants valides. */
  rejected(): Promise<void>;
  /** Une session Claude a répondu : les identifiants sont valides. */
  accepted(): void;
}
