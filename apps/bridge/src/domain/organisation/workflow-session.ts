import type { Id } from "@open-space/shared/domain";

/** Workflow créé pendant la session : identifiant rendu par le serveur et nom du brouillon. */
export interface CreatedWorkflow {
  workflowId: Id;
  name: string;
}

const budget = (value: number): number => Math.max(0, Math.trunc(value));

/**
 * État local d'une session pour les workflows (#213) : budgets de créations et de lancements
 * (chaque demande émise décompte, sauf refus définitif du serveur qui rend l'unité : un délai
 * dépassé ou un serveur injoignable a pu aboutir) et
 * workflows créés pendant la session (lançables sans être au catalogue). Le serveur fait foi ; ce
 * budget évite seulement d'inonder le site.
 */
export class WorkflowSession {
  private creations: number;
  private starts: number;
  private readonly initialCreations: number;
  private readonly initialStarts: number;
  private readonly createdList: CreatedWorkflow[] = [];

  constructor(remainingCreations: number, remainingStarts: number) {
    this.initialCreations = budget(remainingCreations);
    this.initialStarts = budget(remainingStarts);
    this.creations = this.initialCreations;
    this.starts = this.initialStarts;
  }

  get remainingCreations(): number {
    return this.creations;
  }

  get remainingStarts(): number {
    return this.starts;
  }

  get created(): readonly CreatedWorkflow[] {
    return this.createdList;
  }

  /** Décompte une création ; `false` (rien décompté) si le budget est épuisé. */
  spendCreation(): boolean {
    if (this.creations <= 0) return false;
    this.creations -= 1;
    return true;
  }

  /** Décompte un lancement ; `false` (rien décompté) si le budget est épuisé. */
  spendStart(): boolean {
    if (this.starts <= 0) return false;
    this.starts -= 1;
    return true;
  }

  /** Rend une création décomptée (refus définitif), sans dépasser le budget initial. */
  refundCreation(): void {
    this.creations = Math.min(this.initialCreations, this.creations + 1);
  }

  /** Rend un lancement décompté (refus définitif), sans dépasser le budget initial. */
  refundStart(): void {
    this.starts = Math.min(this.initialStarts, this.starts + 1);
  }

  recordCreated(workflowId: Id, name: string): void {
    this.createdList.push({ workflowId, name });
  }
}
