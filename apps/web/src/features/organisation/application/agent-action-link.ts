import type { AgentAction, AgentActionOutcome, Id } from "@open-space/shared/domain";
import type { Result } from "../domain/result";
import type { CompanyApiFailure } from "./company-api";

/**
 * Demande d'un agent à l'organisation (événement `agent.action` du bridge, #212) : la tâche SOURCE, sa
 * tentative, l'agent qui demande et l'action. `requestId` : clé d'idempotence côté serveur.
 */
export interface AgentActionRequest {
  readonly requestId: string;
  readonly taskId: Id;
  readonly attemptId: Id;
  readonly agentId: Id;
  readonly action: AgentAction;
}

/** Port : le lien vers les actions d'organisation d'un agent (le bridge, derrière une couche anti-corruption). */
export interface AgentActionLink {
  /** Les demandes reçues (y compris rejouées à la reconnexion) ; renvoie la désinscription. */
  subscribe(listener: (request: AgentActionRequest) => void): () => void;
  /** Renvoie l'issue au bridge ; `false` si l'ordinateur n'est pas relié (rien n'est parti). */
  reply(requestId: string, outcome: AgentActionOutcome): boolean;
}

/**
 * Port : le serveur du site, qui exécute l'action et fait foi (`POST /api/tasks/from-agent`) : création
 * d'une tâche, d'un workflow, lancement d'un workflow (#212, #213).
 */
export interface AgentActionApi {
  perform(request: AgentActionRequest): Promise<Result<AgentActionOutcome, CompanyApiFailure>>;
}
