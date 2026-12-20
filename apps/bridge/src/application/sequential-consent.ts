import type { LinkDecision, LocalConsent } from "./ports/local-consent";
import type { LinkPrompt } from "../domain/tools/link-prompt";

/**
 * Accord local en file : une seule invite est affichée à la fois, quel que soit le nombre de cas
 * d'usage qui en demandent (liaison d'un outil, ajout ou retrait d'un connecteur). Les demandes
 * suivantes attendent la réponse à la précédente ; une demande interrompue pendant l'attente est
 * refusée sans être affichée. Une saisie qui échoue ne bloque pas la file.
 */
export class SequentialConsent implements LocalConsent {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly inner: LocalConsent) {}

  get interactive(): boolean {
    return this.inner.interactive;
  }

  ask(prompt: LinkPrompt, signal: AbortSignal): Promise<LinkDecision> {
    const run = (): Promise<LinkDecision> =>
      signal.aborted ? Promise.resolve({ approved: false }) : this.inner.ask(prompt, signal);
    const result = this.tail.then(run, run);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
