import type { ExchangeLock } from "../application/exchange-lock";

/** La partie de `navigator.locks` utilisée ici (Web Locks API). */
export interface LockRequester {
  request<T>(
    name: string,
    options: { ifAvailable: true },
    callback: (lock: { name: string } | null) => Promise<T> | T,
  ): Promise<T>;
}

const LOCK_PREFIX = "open-space:ceo-chat:";

/**
 * Verrou entre onglets par Web Locks API (`navigator.locks`, `ifAvailable`) : tenu tant que l'échange
 * dure, rendu à sa fin, et libéré par le navigateur si l'onglet se ferme. Sans cette API (très vieux
 * navigateur), le verrou est toujours accordé : aucune protection entre onglets, mais jamais de blocage.
 */
export class WebLocksExchangeLock implements ExchangeLock {
  constructor(private readonly locks: LockRequester | undefined) {}

  tryAcquire(conversationId: string): Promise<(() => void) | null> {
    const { locks } = this;
    if (!locks) return Promise.resolve(() => {});
    return new Promise((resolveLease) => {
      void locks.request(`${LOCK_PREFIX}${conversationId}`, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolveLease(null);
          return undefined;
        }
        return new Promise<void>((release) => resolveLease(() => release()));
      });
    });
  }
}
