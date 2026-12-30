import { query, type Query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  AgentChatUsageLimitError,
  type AgentChatHooks,
  type AgentChatOutcome,
  type AgentChatResponder,
  type AgentChatSession,
} from "../../application/ports/agent-chat-responder";
import { ClaudeNotSignedInError, isNotSignedInText } from "../../domain/sessions/not-signed-in";
import { isSensitivePath } from "../../domain/workspace/sensitive-paths";
import { buildAgentChatOptions, buildAgentChatPrompt } from "./agent-chat-session-options";
import type { QueryFn } from "./claude-agent-session-launcher";
import { relayReply } from "./reply-stream";
import { usageOf } from "./result-usage";
import { resultErrorDetail } from "./sdk-message-mapper";

type Block = Record<string, unknown>;

const blocksOf = (content: unknown): Block[] =>
  Array.isArray(content) ? (content as Block[]) : [];

/**
 * Filet de sécurité : le remplacement d'un résultat de recherche est appliqué par le SDK, qui
 * pourrait le rejeter après une montée de version. Si un nom sensible atteint quand même le modèle,
 * la réponse est abandonnée. Seuls les résultats de recherche sont des listes de noms de fichiers
 * (les lectures sont gardées avant exécution).
 */
function createSearchTripwire(): (message: SDKMessage) => void {
  const searches = new Set<string>();
  return (message) => {
    if (message.type === "assistant") {
      for (const block of blocksOf(message.message.content)) {
        if (block.type === "tool_use" && (block.name === "Grep" || block.name === "Glob")) {
          searches.add(String(block.id));
        }
      }
    } else if (message.type === "user") {
      for (const block of blocksOf(message.message.content)) {
        if (block.type !== "tool_result" || block.is_error === true) continue;
        if (!searches.has(String(block.tool_use_id))) continue;
        const { content } = block;
        const text =
          typeof content === "string"
            ? content
            : blocksOf(content)
                .map((part) => String(part.text ?? ""))
                .join("\n");
        if (text.split("\n").some((line) => isSensitivePath(line.trim().split(/[\\/]/)))) {
          throw new Error("un résultat de recherche contient un chemin sensible");
        }
      }
    }
  };
}

/** Adapter du port `AgentChatResponder` : une réponse = une session `query()` en lecture seule. */
export class ClaudeAgentChatResponder implements AgentChatResponder {
  constructor(
    private readonly queryFn: QueryFn = (params) => query(params),
    private readonly options: { claudeExecutable?: string } = {},
  ) {}

  async respond(
    session: AgentChatSession,
    hooks: AgentChatHooks,
    signal: AbortSignal,
  ): Promise<AgentChatOutcome> {
    const abort = new AbortController();
    const forwardAbort = () => abort.abort();
    if (signal.aborted) forwardAbort();
    else signal.addEventListener("abort", forwardAbort, { once: true });
    let q: Query | undefined;
    try {
      q = this.queryFn({
        prompt: buildAgentChatPrompt(session),
        options: {
          ...buildAgentChatOptions(session, hooks, abort),
          ...(this.options.claudeExecutable === undefined
            ? {}
            : { pathToClaudeCodeExecutable: this.options.claudeExecutable }),
        },
      });
      const { result, emitted } = await relayReply(q, {
        onText: (text) => hooks.onText(text),
        usageLimitError: () => new AgentChatUsageLimitError(),
        inspect: createSearchTripwire(),
      });
      const usage = usageOf(result);
      if (result.subtype === "error_max_turns" && emitted) {
        return { truncated: true, ...(usage ? { usage } : {}) };
      }
      if (result.subtype !== "success" || result.is_error) {
        if (isNotSignedInText(resultErrorDetail(result))) throw new ClaudeNotSignedInError();
        throw new Error(`la session de discussion a échoué (${result.subtype})`);
      }
      return usage ? { usage } : {};
    } finally {
      signal.removeEventListener("abort", forwardAbort);
      try {
        q?.close();
      } catch {
        // Fermeture au mieux : le sous-processus peut déjà être terminé.
      }
    }
  }
}
