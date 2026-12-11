import type { CeoChatLink, CeoChatNotice } from "@/features/organisation/application/ceo-chat-link";
import type { ChatRequest } from "@/features/organisation/domain/ceo-chat";

/** Lien en mémoire vers la discussion avec le CEO : le test émet des notices et lit les demandes envoyées. */
export class FakeCeoChatLink implements CeoChatLink {
  readonly sent: ChatRequest[] = [];
  readonly cancelled: string[] = [];
  /** `false` : l'ordinateur n'est pas relié, `send` et `cancel` refusent. */
  linked = true;
  /** La requête tient-elle dans la commande ? (la mesure en octets est celle de l'adapter réel) */
  fitsRule: (request: ChatRequest) => boolean = () => true;
  private readonly listeners = new Set<(notice: CeoChatNotice) => void>();

  subscribe(listener: (notice: CeoChatNotice) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  fits(request: ChatRequest): boolean {
    return this.fitsRule(request);
  }

  send(request: ChatRequest): boolean {
    if (!this.linked) return false;
    this.sent.push(request);
    return true;
  }

  cancel(requestId: string): boolean {
    if (!this.linked) return false;
    this.cancelled.push(requestId);
    return true;
  }

  emit(notice: CeoChatNotice): void {
    for (const listener of [...this.listeners]) listener(notice);
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}
