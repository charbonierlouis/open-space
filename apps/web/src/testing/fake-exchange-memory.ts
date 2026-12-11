import type { ExchangeMemory } from "@/features/organisation/application/exchange-memory";

/** Mémoire en mémoire partagée entre plusieurs « onglets » (instances de `CeoChat`). */
export class FakeExchangeMemory implements ExchangeMemory {
  readonly givenUp = new Set<string>();

  wasGivenUp(messageId: string): boolean {
    return this.givenUp.has(messageId);
  }

  giveUp(messageId: string): void {
    this.givenUp.add(messageId);
  }
}
