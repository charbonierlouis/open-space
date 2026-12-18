import type { AgentActionOutcome } from "@open-space/shared/domain";
import type { CompanyApiFailure } from "./company-api";
import type { AgentActionApi, AgentActionLink, AgentActionRequest } from "./agent-action-link";

/** Requêtes déjà répondues retenues pour ignorer un rejeu du bridge (la borne protège la mémoire). */
const MAX_ANSWERED = 100;

/** Refus rendu quand l'onglet n'a pas pu obtenir de réponse du serveur : un autre onglet peut encore répondre. */
function unavailable(failure: CompanyApiFailure): AgentActionOutcome {
  return {
    status: "refused",
    code: "unavailable",
    message:
      failure.kind === "unauthenticated"
        ? "La session du site a expiré : l'action n'a pas pu être faite depuis cet onglet."
        : "Le site n'a pas pu joindre le serveur : l'action n'a pas pu être faite depuis cet onglet.",
  };
}

/**
 * Cas d'usage : répond aux actions d'organisation d'un agent (#212 : tâche ; #213 : créer un workflow, lancer un workflow). Chaque demande `agent.action` est
 * transmise au serveur (qui crée la tâche, valide tout et reste idempotent par `requestId` : plusieurs
 * onglets ne créent qu'une tâche), puis son issue est renvoyée telle quelle au bridge. Un appel en échec
 * devient `refused/unavailable` (non définitif pour le bridge). Un `requestId` déjà répondu, ou en cours
 * d'appel, n'est pas traité deux fois (rejeu du bridge à la reconnexion) ; si la réponse n'a pas pu
 * partir, il sera de nouveau traité au prochain rejeu.
 */
export class AnswerAgentAction {
  private readonly inFlight = new Set<string>();
  private readonly answered = new Set<string>();

  constructor(
    private readonly link: AgentActionLink,
    private readonly api: AgentActionApi,
    /** Une tâche vient d'être créée ou lancée dans un workflow : relire le tableau (donc les exécutions) et répartir. */
    private readonly onTaskCreated: () => void,
    /** Un workflow vient d'être créé par un agent : relire la liste des workflows. */
    private readonly onWorkflowCreated: () => void,
  ) {}

  /** Écoute les demandes du bridge ; renvoie l'arrêt. */
  start(): () => void {
    return this.link.subscribe((request) => void this.answer(request));
  }

  private async answer(request: AgentActionRequest): Promise<void> {
    const { requestId } = request;
    if (this.inFlight.has(requestId) || this.answered.has(requestId)) return;
    this.inFlight.add(requestId);
    try {
      const result = await this.api.perform(request);
      const outcome = result.ok ? result.value : unavailable(result.error);
      if (this.link.reply(requestId, outcome)) this.remember(requestId);
      if (outcome.status === "done") {
        if (outcome.result.kind === "create_workflow") this.onWorkflowCreated();
        else this.onTaskCreated();
      }
    } finally {
      this.inFlight.delete(requestId);
    }
  }

  private remember(requestId: string): void {
    this.answered.add(requestId);
    const oldest = this.answered.values().next().value;
    if (this.answered.size > MAX_ANSWERED && oldest !== undefined) this.answered.delete(oldest);
  }
}
