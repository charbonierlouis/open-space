import { query, type Query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CeoChatUsageLimitError,
  type CeoChatHooks,
  type CeoChatOutcome,
  type CeoChatResponder,
} from "../../application/ports/ceo-chat-responder";
import type { CeoChatRequest } from "../../domain/ceo/chat/ceo-chat-request";
import { ClaudeNotSignedInError, isNotSignedInText } from "../../domain/sessions/not-signed-in";
import {
  supportsCeoRecruitmentProposal,
  supportsCeoRoutineProposal,
} from "../../domain/ceo/chat/protocol-support";
import { createCeoChatServer } from "./ceo-chat-server";
import { buildCeoChatOptions, buildCeoChatPrompt } from "./ceo-chat-session-options";
import type { QueryFn } from "./claude-agent-session-launcher";
import { usageOf } from "./result-usage";
import { mapSdkMessage, resultErrorDetail, type RateLimitState } from "./sdk-message-mapper";

/** Texte des blocs `text` d'un message d'assistant (la réflexion et les appels d'outil sont ignorés). */
function textOf(message: Extract<SDKMessage, { type: "assistant" }>): string {
  return (message.message.content as unknown as Array<Record<string, unknown>>)
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("");
}

/** Message du fil principal (pas d'un sous-agent). */
const isMainThread = (message: SDKMessage): boolean =>
  !("parent_tool_use_id" in message) ||
  message.parent_tool_use_id === null ||
  message.parent_tool_use_id === undefined;

/**
 * Adapter du port `CeoChatResponder` : une réponse = un appel à `query()` du Claude Agent SDK, dans
 * une session SANS AUCUN outil du SDK (voir `buildCeoChatOptions`), avec les quatre outils internes
 * en processus. Le texte est relayé au fil de l'eau (flux partiel) ; à défaut de flux partiel, au
 * message complet. Un nouveau tour de parole est séparé du précédent par un paragraphe.
 *
 * Dossier de travail : le SDK en exige un ; on lui donne un dossier temporaire vide et neutre,
 * créé pour la réponse puis supprimé.
 */
export class ClaudeCeoChatResponder implements CeoChatResponder {
  constructor(
    private readonly queryFn: QueryFn = (params) => query(params),
    /** `claudeExecutable` : binaire Claude à lancer (#81) ; absent, celui du SDK. */
    private readonly options: { claudeExecutable?: string } = {},
  ) {}

  async respond(
    request: CeoChatRequest,
    hooks: CeoChatHooks,
    signal: AbortSignal,
  ): Promise<CeoChatOutcome> {
    const cwd = await mkdtemp(join(tmpdir(), "open-space-ceo-chat-"));
    const abort = new AbortController();
    const forwardAbort = () => abort.abort();
    if (signal.aborted) forwardAbort();
    else signal.addEventListener("abort", forwardAbort, { once: true });
    let q: Query | undefined;
    try {
      // Une proposition acceptée compte comme une réponse, même sans texte.
      let proposed = false;
      const tracked: CeoChatHooks = {
        onText: (text) => hooks.onText(text),
        proposeTask: (raw) => {
          const verdict = hooks.proposeTask(raw);
          if (verdict.accepted) proposed = true;
          return verdict;
        },
        proposeRoutine: (raw) => {
          const verdict = hooks.proposeRoutine(raw);
          if (verdict.accepted) proposed = true;
          return verdict;
        },
        proposeRecruitment: (raw) => {
          const verdict = hooks.proposeRecruitment(raw);
          if (verdict.accepted) proposed = true;
          return verdict;
        },
      };
      const routineProposals = supportsCeoRoutineProposal(request.protocolVersion ?? 0);
      // Sans profil recrutable (site sans catalogue, ou tous embauchés), l'outil n'a pas lieu d'être.
      const recruitmentProposals =
        supportsCeoRecruitmentProposal(request.protocolVersion ?? 0) &&
        (request.context.recruitableProfiles?.length ?? 0) > 0;
      q = this.queryFn({
        prompt: buildCeoChatPrompt(request, { recruitmentProposals }),
        options: {
          ...buildCeoChatOptions({
            model: request.model,
            cwd,
            abortController: abort,
            routineProposals,
            recruitmentProposals,
            server: createCeoChatServer(request.context, tracked, {
              routineProposals,
              recruitmentProposals,
            }),
          }),
          ...(this.options.claudeExecutable === undefined
            ? {}
            : { pathToClaudeCodeExecutable: this.options.claudeExecutable }),
        },
      });
      return await this.consume(q, hooks, () => proposed);
    } finally {
      signal.removeEventListener("abort", forwardAbort);
      try {
        q?.close();
      } catch {
        // Fermeture au mieux : le sous-processus peut déjà être terminé.
      }
      await rm(cwd, { recursive: true, force: true });
    }
  }

  private async consume(
    q: Query,
    hooks: CeoChatHooks,
    hasProposal: () => boolean,
  ): Promise<CeoChatOutcome> {
    const rateLimits: RateLimitState = {};
    /** Début d'un tour de parole : le texte suivant est séparé du précédent par un paragraphe. */
    let newTurn = true;
    let emitted = false;
    /** Le tour en cours a déjà été relayé par le flux partiel. */
    let streamed = false;
    const relay = (text: string) => {
      if (text === "") return;
      hooks.onText(newTurn && emitted ? `\n\n${text}` : text);
      newTurn = false;
      emitted = true;
    };

    for await (const message of q) {
      if (
        mapSdkMessage(message, rateLimits).some(
          (m) => m.kind === "failed" && m.reason === "usage_limit",
        )
      ) {
        throw new CeoChatUsageLimitError();
      }
      if (!isMainThread(message)) continue;
      if (message.type === "stream_event") {
        const event = message.event as { type?: string; delta?: { type?: string; text?: unknown } };
        if (event.type === "message_start") {
          newTurn = true;
          streamed = false;
        } else if (
          event.type === "content_block_delta" &&
          event.delta?.type === "text_delta" &&
          typeof event.delta.text === "string"
        ) {
          relay(event.delta.text);
          streamed = true;
        }
      } else if (message.type === "assistant") {
        if (!streamed) relay(textOf(message));
        newTurn = true;
        streamed = false;
      } else if (message.type === "result") {
        if (message.subtype === "error_max_turns" && (emitted || hasProposal())) {
          // Trop de tours : le texte déjà relayé et la proposition acceptée sont rendus, coupés.
          const usage = usageOf(message);
          return { truncated: true, ...(usage ? { usage } : {}) };
        }
        if (message.subtype !== "success" || message.is_error) {
          if (isNotSignedInText(resultErrorDetail(message))) throw new ClaudeNotSignedInError();
          throw new Error(`la session du CEO a échoué (${message.subtype})`);
        }
        const usage = usageOf(message);
        return usage ? { usage } : {};
      }
    }
    throw new Error("la session du CEO s'est terminée sans résultat");
  }
}
