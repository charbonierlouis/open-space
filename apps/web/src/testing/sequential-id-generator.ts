import type { IdGenerator } from "@/features/organisation/application/ports";

/** Générateur d'identifiants prévisibles (`id-1`, `id-2`…) pour les tests. */
export class SequentialIdGenerator implements IdGenerator {
  private counter = 0;

  constructor(private readonly prefix = "id") {}

  newId(): string {
    this.counter += 1;
    return `${this.prefix}-${this.counter}`;
  }
}
