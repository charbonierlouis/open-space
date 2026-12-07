import type { AccountRow } from "../../domain/sessions/claude-sign-in";

export type { AccountRow };

/** Compte Claude de l'ordinateur, lu sans lancer de tâche ni consommer de jeton (#157). */
export interface ClaudeAccountProbe {
  /** Champs d'identification du compte ; rejette en cas d'échec ou de délai dépassé. */
  readAccount(): Promise<AccountRow>;
}
