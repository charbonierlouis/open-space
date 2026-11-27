import type { Id } from "@open-space/shared/domain";
import type { LiveSessions } from "./live-sessions";
import type { SessionLink } from "./ports";

/**
 * Cas d'usage : répond à une demande d'autorisation d'un agent. La demande est retirée de l'état
 * local seulement si la réponse est partie ; l'ordinateur étant déconnecté, elle reste visible
 * (le bridge la rejouera à la reconnexion si elle n'a pas expiré).
 */
export class AnswerPermission {
  constructor(
    private readonly link: SessionLink,
    private readonly sessions: LiveSessions,
  ) {}

  execute(requestId: Id, answer: { allow: boolean; message?: string }): boolean {
    const sent = this.link.send({
      type: "AnswerPermission",
      requestId,
      allow: answer.allow,
      ...(answer.message !== undefined ? { message: answer.message } : {}),
    });
    if (sent) this.sessions.forget(requestId);
    return sent;
  }
}
