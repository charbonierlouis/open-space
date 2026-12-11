import type { ExchangeLock } from "@/features/organisation/application/exchange-lock";

/**
 * Verrou en mémoire partagé entre plusieurs « onglets » (instances de `CeoChat`) : une clé tenue ne
 * se reprend pas avant d'avoir été rendue.
 */
export class FakeExchangeLock implements ExchangeLock {
  readonly held = new Set<string>();

  async tryAcquire(key: string): Promise<(() => void) | null> {
    if (this.held.has(key)) return null;
    this.held.add(key);
    return () => {
      this.held.delete(key);
    };
  }
}
