import type { Id } from "@open-space/shared/domain";
import type { LiveSessions } from "./live-sessions";
import type { SessionLink } from "./ports";

/**
 * Cas d'usage : répond à une demande d'autorisation d'un agent. La demande est retirée de l'état
 * local seulement si la réponse est partie. Si `send` renvoie `false`, le lien est déjà perdu et
 * `unlinked` a déjà vidé les demandes : il n'y a rien à retirer (le bridge rejouera celles qui
 * n'ont pas expiré à la reconnexion).
 */
export class AnswerPermission {
  constructor(
    private readonly link: SessionLink,
    private readonly sessions: LiveSessions,
  ) {}

  execute(
    requestId: Id,
    answer: { allow: boolean; message?: string; alwaysAllow?: true },
  ): boolean {
    // La règle est relue à la réponse (#69) : un accord pour un outil devenu interdit devient un refus.
    if (answer.allow && this.sessions.isForbiddenRequest(requestId)) {
      const refused = this.sessions.sendRefusal(requestId);
      if (refused) this.sessions.forget(requestId);
      return refused;
    }
    const sent = this.link.send({
      type: "AnswerPermission",
      requestId,
      allow: answer.allow,
      ...(answer.message !== undefined ? { message: answer.message } : {}),
      ...(answer.allow && answer.alwaysAllow === true ? { alwaysAllow: true as const } : {}),
    });
    if (sent) this.sessions.forget(requestId);
    return sent;
  }
}
