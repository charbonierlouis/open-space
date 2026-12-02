import { err } from "../domain/result";
import type { CompanyAction } from "./company-state";
import type { RecoveredLoad } from "./session-recovery";

/** Canal unique « la session a disparu » : alimenté par le client HTTP, écouté par `CompanyProvider`. */
export class SessionLossSignal {
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/** Instance de l'application : un seul navigateur, une seule session. */
export const sessionLossSignal = new SessionLossSignal();

/**
 * Plusieurs lectures échouent en 401 en même temps : une seule reprise à la fois. Une reprise
 * qui échoue n'en bloque pas une suivante.
 */
export function createSessionLossHandler(recover: () => Promise<void>): () => void {
  let running = false;
  return () => {
    if (running) return;
    running = true;
    void recover()
      .catch(() => undefined)
      .finally(() => {
        running = false;
      });
  };
}

/**
 * Traduit l'issue d'une reprise lancée en arrière-plan (l'application est déjà affichée) en action
 * sur l'état : seule la perte réelle de session change l'écran, pas un 401 passager.
 */
export function backgroundRecoveryAction(recovered: RecoveredLoad): CompanyAction | null {
  switch (recovered.kind) {
    case "redirect":
      return { type: "loaded", result: err({ kind: "unauthenticated" }) };
    case "session-invalid":
      return { type: "session-invalid" };
    case "done":
      return null;
  }
}
