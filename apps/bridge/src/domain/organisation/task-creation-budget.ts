/**
 * Budget local d'une session pour créer des tâches (#212) : chaque demande émise décompte, quelle
 * que soit son issue (un délai dépassé a pu créer la tâche). Le serveur fait foi ; ce budget évite
 * seulement d'inonder le site.
 */
export class TaskCreationBudget {
  private left: number;

  constructor(remaining: number) {
    this.left = Math.max(0, Math.trunc(remaining));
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
}
