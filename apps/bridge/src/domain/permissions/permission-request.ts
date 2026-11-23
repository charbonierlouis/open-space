import type { Id, PermissionOutcome } from "@open-space/shared/domain";

export const DENY_TIMEOUT_MESSAGE =
  "Pas de réponse de l'utilisateur dans le délai : action refusée. Ne réessaie pas la même action ; continue autrement ou termine en expliquant ce qui bloque.";
export const DENY_CANCELLED_MESSAGE = "Demande annulée : la tâche est terminée ou interrompue.";
export const DENY_DEFAULT_MESSAGE = "L'utilisateur a refusé cette action.";

/** Verdict rendu à l'agent pour un appel d'outil soumis à l'utilisateur. */
export type PermissionVerdict = { behavior: "allow" } | { behavior: "deny"; message: string };

/** Résolution d'une demande : son issue et le verdict qui en découle pour l'agent. */
export interface PermissionResolution {
  outcome: PermissionOutcome;
  verdict: PermissionVerdict;
}

export interface PermissionRequestProps {
  requestId: Id;
  agentId: Id;
  taskId: Id;
  toolUseId: string;
  tool: string;
  /** Entrée intégrale de l'outil (celle qui sera exécutée en cas d'accord). */
  input: Record<string, unknown>;
  /** Raison donnée par le SDK, si présente. */
  decisionReason?: string;
  /** Horodatage (ms) au-delà duquel la demande expire. */
  expiresAt: number;
}

/**
 * Demande de permission posée à l'utilisateur pour un appel d'outil. Règle : la première issue
 * l'emporte (réponse, délai ou annulation) ; une seconde résolution est sans effet.
 */
export class PermissionRequest {
  private resolved: PermissionOutcome | undefined;

  constructor(private readonly props: PermissionRequestProps) {}

  get requestId(): Id {
    return this.props.requestId;
  }
  get agentId(): Id {
    return this.props.agentId;
  }
  get taskId(): Id {
    return this.props.taskId;
  }
  get toolUseId(): string {
    return this.props.toolUseId;
  }
  get tool(): string {
    return this.props.tool;
  }
  get input(): Record<string, unknown> {
    return this.props.input;
  }
  get decisionReason(): string | undefined {
    return this.props.decisionReason;
  }
  get expiresAt(): number {
    return this.props.expiresAt;
  }

  /** Issue de la demande, `undefined` tant qu'elle attend. */
  get outcome(): PermissionOutcome | undefined {
    return this.resolved;
  }

  get isResolved(): boolean {
    return this.resolved !== undefined;
  }

  /**
   * Résout la demande. `message` : raison du refus (issue `denied` seulement). Renvoie `null` si
   * la demande était déjà résolue.
   */
  settle(outcome: PermissionOutcome, message?: string): PermissionResolution | null {
    if (this.resolved !== undefined) return null;
    this.resolved = outcome;
    switch (outcome) {
      case "allowed":
        return { outcome, verdict: { behavior: "allow" } };
      case "timeout":
        return { outcome, verdict: { behavior: "deny", message: DENY_TIMEOUT_MESSAGE } };
      case "cancelled":
        return { outcome, verdict: { behavior: "deny", message: DENY_CANCELLED_MESSAGE } };
      case "denied":
        return { outcome, verdict: { behavior: "deny", message: message || DENY_DEFAULT_MESSAGE } };
    }
  }
}
