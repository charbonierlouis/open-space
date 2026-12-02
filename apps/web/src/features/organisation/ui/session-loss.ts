import { err } from "../domain/result";
import type { CompanyAction } from "./company-state";
import type { RecoveredLoad } from "./session-recovery";

/** Canal d'événement sans donnée : abonnement, désabonnement, notification. */
class Signal {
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

/** Canal unique « la session a disparu » : alimenté par le client HTTP, écouté par `CompanyProvider`. */
export class SessionLossSignal extends Signal {}

/**
 * « La session est rétablie » : émis par `CompanyProvider` quand la reprise réussit, écouté par
 * l'organisation, qui recharge bureaux, agents et tâches (les vues en 401 restaient « indisponibles »).
 */
export class SessionRestoredSignal extends Signal {}

/** Instances de l'application : un seul navigateur, une seule session. */
export const sessionLossSignal = new SessionLossSignal();
export const sessionRestoredSignal = new SessionRestoredSignal();

/** Vrai quand la reprise a retrouvé l'entreprise : les lectures qui ont échoué peuvent être relancées. */
export function isSessionRestored(recovered: RecoveredLoad): boolean {
  return recovered.kind === "done" && recovered.result.ok;
}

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
