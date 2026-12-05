import type { Logger } from "./ports/logger";
import type { ConsentAnswer, ConsentPresenter, ConsentPrompt } from "./ports/consent-presenter";

/** Envoie la réponse à l'hôte (jamais journalisée : elle peut porter un secret). */
export type ConsentReply = (requestId: number, decision: ConsentAnswer) => void;

const REFUSED: ConsentAnswer = { approved: false };

/**
 * Accord local dans la coque (#156) : reçoit la demande de l'hôte du bridge, la fait afficher sur
 * l'ordinateur, puis renvoie la réponse. Refus par défaut (échec d'affichage compris). Une seule
 * demande à la fois : l'hôte n'en envoie qu'une, une seconde (hôte défaillant) est refusée aussitôt,
 * sans toucher à celle qui est affichée. Une demande annulée ferme l'affichage et ne reçoit pas de
 * réponse (l'hôte l'a déjà abandonnée). Aucun contenu de réponse n'est journalisé.
 */
export class AnswerConsentRequests {
  private current: { requestId: number; controller: AbortController } | null = null;

  constructor(
    private readonly presenter: ConsentPresenter,
    private readonly reply: ConsentReply,
    private readonly logger: Logger,
  ) {}

  request(requestId: number, prompt: ConsentPrompt): void {
    if (this.current) {
      this.reply(requestId, REFUSED);
      return;
    }
    const controller = new AbortController();
    this.current = { requestId, controller };
    void this.presenter.present(prompt, controller.signal).then(
      (decision) => this.settle(requestId, controller, decision),
      () => {
        // Jamais le détail : l'erreur d'un affichage ne doit pas pouvoir porter de saisie.
        this.logger.error("L'affichage de la demande d'accord local a échoué : refus.");
        this.settle(requestId, controller, REFUSED);
      },
    );
  }

  cancel(requestId: number): void {
    if (this.current?.requestId !== requestId) return;
    // Libérée aussitôt : un afficheur qui ignorerait le signal ne bloque pas les demandes suivantes.
    const { controller } = this.current;
    this.current = null;
    controller.abort();
  }

  /** L'hôte a disparu : plus personne à qui répondre. */
  cancelAll(): void {
    const controller = this.current?.controller;
    this.current = null;
    controller?.abort();
  }

  private settle(requestId: number, controller: AbortController, decision: ConsentAnswer): void {
    if (this.current?.controller === controller) this.current = null;
    if (controller.signal.aborted) return;
    this.reply(requestId, decision);
  }
}
