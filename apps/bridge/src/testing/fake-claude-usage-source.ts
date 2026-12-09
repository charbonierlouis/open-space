import type { ClaudeUsageSource, UsageReading } from "../application/ports/claude-usage-source";

/** Source de l'utilisation en mémoire : renvoie la lecture programmée, ou échoue. */
export class FakeClaudeUsageSource implements ClaudeUsageSource {
  reads = 0;
  /** Lecture rendue ; `Error` : la lecture échoue. */
  next: UsageReading | Error = { kind: "readings", readings: [] };
  /** Si défini, la lecture attend cette promesse (lecture « en cours »). */
  gate: Promise<void> | undefined;

  async read(): Promise<UsageReading> {
    this.reads += 1;
    if (this.gate) await this.gate;
    if (this.next instanceof Error) throw this.next;
    return this.next;
  }
}
