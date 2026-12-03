import type { CeoAnswer, CeoDecider } from "../application/ports/ceo-decider";
import type { CeoRequest } from "../domain/ceo/ceo-request";

/** Un appel en cours, résolu à la main par le test. */
export interface PendingDecision {
  request: CeoRequest;
  signal: AbortSignal;
  resolve(answer: CeoAnswer): void;
  reject(error: unknown): void;
}

/** Décideur piloté à la main : chaque appel reste en attente jusqu'à `resolve` / `reject`. */
export class FakeCeoDecider implements CeoDecider {
  readonly calls: PendingDecision[] = [];

  decide(request: CeoRequest, signal: AbortSignal): Promise<CeoAnswer> {
    return new Promise<CeoAnswer>((resolve, reject) => {
      this.calls.push({ request, signal, resolve, reject });
    });
  }
}
