import { validateAgentQuestion, type QuestionAsking } from "../domain/sessions/agent-question";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { SessionPool } from "../domain/sessions/session-pool";
import type { FinishSession } from "./finish-session";
import type { SessionRuns } from "./session-runs";

/**
 * Outil `ask_user` (#326) : l'agent pose une question à l'utilisateur. Une question peut attendre des
 * heures, donc la session n'est pas suspendue : elle se termine, et la réponse relancera la tâche.
 * Une entrée invalide est refusée avec un message ; la session continue alors.
 */
export class AskUser {
  constructor(
    private readonly pool: SessionPool,
    private readonly runs: SessionRuns,
    private readonly finish: FinishSession,
  ) {}

  execute(session: AgentSession, input: unknown): QuestionAsking {
    const validation = validateAgentQuestion(input);
    if (!validation.ok) return { accepted: false, message: validation.message };
    if (!this.finish.ask(session, validation.question)) {
      return { accepted: false, message: "La session est terminée : la question n'est pas posée." };
    }
    // Comme une interruption : l'agent reste occupé tant que sa boucle n'est pas réellement arrêtée.
    if (this.runs.isRunning(session)) this.pool.markStopping(session);
    this.runs.abort(session);
    return { accepted: true };
  }
}
