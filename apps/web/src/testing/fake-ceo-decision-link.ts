import type {
  CeoDecideRequest,
  CeoDecisionLink,
  CeoNotice,
} from "@/features/organisation/application/ceo-decision-link";

/** Lien en mémoire vers la décision du CEO : le test émet des notices et lit les demandes envoyées. */
export class FakeCeoDecisionLink implements CeoDecisionLink {
  readonly sent: CeoDecideRequest[] = [];
  /** `false` : l'ordinateur n'est pas relié, `decide` refuse. */
  linked = true;
  private readonly listeners = new Set<(notice: CeoNotice) => void>();

  subscribe(listener: (notice: CeoNotice) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  decide(request: CeoDecideRequest): boolean {
    if (!this.linked) return false;
    this.sent.push(request);
    return true;
  }

  emit(notice: CeoNotice): void {
    for (const listener of [...this.listeners]) listener(notice);
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}
