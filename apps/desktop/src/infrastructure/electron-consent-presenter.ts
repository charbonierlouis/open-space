import type {
  ConsentAnswer,
  ConsentPresenter,
  ConsentPrompt,
} from "../application/ports/consent-presenter";

/**
 * Accord local de la coque (#156) : boîte native quand il n'y a rien à saisir, petite fenêtre dédiée
 * quand l'utilisateur doit saisir une clé ou des variables (une boîte native ne permet aucune saisie).
 */
export class ElectronConsentPresenter implements ConsentPresenter {
  constructor(
    private readonly dialog: ConsentPresenter,
    private readonly window: ConsentPresenter,
  ) {}

  present(prompt: ConsentPrompt, signal: AbortSignal): Promise<ConsentAnswer> {
    return (prompt.collects === "none" ? this.dialog : this.window).present(prompt, signal);
  }
}
