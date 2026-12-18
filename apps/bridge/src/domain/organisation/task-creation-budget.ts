/**
 * Budget local d'une session pour créer des tâches (#212) : chaque demande émise décompte, sauf
 * refus définitif du serveur (l'unité est rendue) ; un délai dépassé ou un serveur injoignable
 * décompte (la tâche a pu être créée). Le serveur fait foi ; ce budget évite seulement d'inonder
 * le site.
 */
export class TaskCreationBudget {
  private left: number;
  private readonly initial: number;

  constructor(remaining: number) {
    this.initial = Math.max(0, Math.trunc(remaining));
    this.left = this.initial;
  }

  get remaining(): number {
    return this.left;
  }

  /** Décompte une demande ; `false` (rien décompté) si le budget est épuisé. */
  spend(): boolean {
    if (this.left <= 0) return false;
    this.left -= 1;
    return true;
  }

  /** Rend une unité décomptée (refus définitif), sans dépasser le budget initial. */
  refund(): void {
    this.left = Math.min(this.initial, this.left + 1);
  }
}
