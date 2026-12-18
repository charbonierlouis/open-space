import { AnswerAgentAction } from "../application/answer-agent-action";
import { BridgeAgentActionLink } from "../infrastructure/bridge-agent-action-link";
import type { ChannelLike } from "../infrastructure/bridge-task-execution-link";
import { HttpAgentActionApi } from "../infrastructure/http-agent-action-api";
import { browserFetch } from "./browser-fetch";

/**
 * Racine de composition des actions d'organisation d'un agent côté navigateur (#212) : la couche
 * anti-corruption sur le canal du bridge, l'API locale par `fetch` et le cas d'usage. Rien n'est écouté
 * avant `start()`.
 */
export function composeAgentActions(
  channel: ChannelLike,
  deps: { onTaskCreated: () => void; onWorkflowCreated: () => void },
): AnswerAgentAction {
  return new AnswerAgentAction(
    new BridgeAgentActionLink(channel),
    new HttpAgentActionApi(browserFetch),
    deps.onTaskCreated,
    deps.onWorkflowCreated,
  );
}
