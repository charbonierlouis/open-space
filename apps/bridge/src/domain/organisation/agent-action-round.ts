import type { AgentActionKind, AgentActionOutcome } from "@open-space/shared/domain";
import { isFinalAgentActionOutcome } from "@open-space/shared/domain";

/** Effet d'une réponse (ou d'un départ) sur la demande en attente. */
export type RoundAnswer =
  /** Réponse hors contrat (autre sorte que la demande) : ignorée, la demande reste en attente. */
  { kind: "invalid" } | { kind: "waiting" } | { kind: "settled"; outcome: AgentActionOutcome };

/**
 * Tour de réponses d'une action d'organisation diffusée à plusieurs connexions (onglets). La
 * première réponse définitive conclut ; `unavailable` ne conclut que si toutes les connexions
 * ouvertes qui ont reçu la demande l'ont rendu.
 */
export class AgentActionRound {
  private readonly recipients: Set<string>;
  private readonly unavailable = new Set<string>();
  private lastUnavailable: AgentActionOutcome | undefined;

  constructor(
    readonly kind: AgentActionKind,
    recipients: Iterable<string>,
  ) {
    this.recipients = new Set(recipients);
  }

  /** Une connexion qui reçoit la demande (rejeu) devient attendue. */
  addRecipient(connectionId: string): void {
    this.recipients.add(connectionId);
  }

  /** La connexion est fermée : elle n'est plus attendue ; peut conclure sur des `unavailable`. */
  removeRecipient(connectionId: string): RoundAnswer {
    this.recipients.delete(connectionId);
    this.unavailable.delete(connectionId);
    const last = this.lastUnavailable;
    return last !== undefined && this.allUnavailable()
      ? { kind: "settled", outcome: last }
      : { kind: "waiting" };
  }

  answer(connectionId: string, outcome: AgentActionOutcome): RoundAnswer {
    if (outcome.status === "done" && outcome.result.kind !== this.kind) return { kind: "invalid" };
    if (isFinalAgentActionOutcome(outcome)) return { kind: "settled", outcome };
    this.unavailable.add(connectionId);
    this.lastUnavailable = outcome;
    return this.allUnavailable() ? { kind: "settled", outcome } : { kind: "waiting" };
  }

  private allUnavailable(): boolean {
    return this.recipients.size > 0 && [...this.recipients].every((id) => this.unavailable.has(id));
  }
}
