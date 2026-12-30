import { query, type Query } from "@anthropic-ai/claude-agent-sdk";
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
import { relayReply } from "./reply-stream";
import { resultErrorDetail } from "./sdk-message-mapper";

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
    const { result, emitted } = await relayReply(q, {
      onText: (text) => hooks.onText(text),
      usageLimitError: () => new CeoChatUsageLimitError(),
    });
    if (result.subtype === "error_max_turns" && (emitted || hasProposal())) {
      // Trop de tours : le texte déjà relayé et la proposition acceptée sont rendus, coupés.
      const usage = usageOf(result);
      return { truncated: true, ...(usage ? { usage } : {}) };
    }
    if (result.subtype !== "success" || result.is_error) {
      if (isNotSignedInText(resultErrorDetail(result))) throw new ClaudeNotSignedInError();
      throw new Error(`la session du CEO a échoué (${result.subtype})`);
    }
    const usage = usageOf(result);
    return usage ? { usage } : {};
  }
}
