import type {
  CeoChatHooks,
  CeoChatOutcome,
  CeoChatResponder,
} from "../application/ports/ceo-chat-responder";
import type { CeoChatRequest } from "../domain/ceo/chat/ceo-chat-request";

/** Un appel en cours, piloté à la main par le test (texte, proposition, fin). */
export interface PendingChat {
  request: CeoChatRequest;
  hooks: CeoChatHooks;
  signal: AbortSignal;
  resolve(outcome?: CeoChatOutcome): void;
  reject(error: unknown): void;
}

/** Répondeur du CEO piloté à la main : chaque appel reste en attente jusqu'à `resolve` / `reject`. */
export class FakeCeoChatResponder implements CeoChatResponder {
  readonly calls: PendingChat[] = [];

  respond(
    request: CeoChatRequest,
    hooks: CeoChatHooks,
    signal: AbortSignal,
  ): Promise<CeoChatOutcome> {
    return new Promise<CeoChatOutcome>((resolve, reject) => {
      this.calls.push({
        request,
        hooks,
        signal,
        resolve: (outcome = {}) => resolve(outcome),
        reject,
      });
    });
  }
}
