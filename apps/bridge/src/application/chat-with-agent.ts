import path from "node:path";
import {
  AGENT_CHAT_TIMEOUT_MS,
  MAX_AGENT_CHAT_DELTA_LENGTH,
  MAX_AGENT_CHAT_REPLY_LENGTH,
  type AgentChatFailureReason,
  type Id,
} from "@open-space/shared/domain";
import { MAX_AGENT_CHATS_PER_BRIDGE } from "../domain/agent-chat/agent-chat-limits";
import type { AgentChatRequest } from "../domain/agent-chat/agent-chat-request";
import type { AgentChatEvent } from "../domain/agent-chat/events";
import { isNotSignedInError, NOT_SIGNED_IN_MESSAGE } from "../domain/sessions/not-signed-in";
import { StreamedReply } from "../domain/text/streamed-reply";
import { isInside, pathSegments } from "../domain/workspace/path-segments";
import { isSensitivePath } from "../domain/workspace/sensitive-paths";
import { createAgentChatGuard } from "./guard-agent-chat-tool";
import {
  AgentChatUsageLimitError,
  type AgentChatOutcome,
  type AgentChatResponder,
  type AgentChatSession,
} from "./ports/agent-chat-responder";
import type { ClaudeAuthHealth } from "./ports/claude-auth-health";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

/** Plafond de l'attente de fermeture d'une session abandonnée, avant libération de sa place. */
export const AGENT_CHAT_ABANDON_GRACE_MS = 10_000;

export interface ChatWithAgentDeps {
  responder: AgentChatResponder;
  scheduler: Scheduler;
  logger: Logger;
  fs: WorkspaceFileSystem;
  workspaceRoot: string;
  authHealth?: ClaudeAuthHealth;
}

export type AgentChatEmitter = (event: AgentChatEvent) => void;

/** Réponse en cours (ou abandonnée, dont la session n'a pas encore fini de se fermer). */
interface Chat {
  connectionId: string;
  session: AgentChatSession;
  emit: AgentChatEmitter;
  abort: AbortController;
  reply: StreamedReply;
  /** Terminée pour l'émetteur : plus aucun événement, plus d'outil accepté. */
  concluded: boolean;
  cancelTimer: () => void;
  cancelGrace: () => void;
  resolveConcluded: () => void;
}

/**
 * Cas d'usage « discuter avec un agent » (#329) : une réponse en lecture seule, hors de toute tâche,
 * du pool de sessions et du snapshot : rien n'est interrompu ni rendu « occupé ». Une réponse à la
 * fois par agent et `MAX_AGENT_CHATS_PER_BRIDGE` sur le bridge ; au-delà, refus immédiat.
 */
export class ChatWithAgent {
  private readonly chats = new Set<Chat>();

  constructor(private readonly deps: ChatWithAgentDeps) {}

  /** Sessions de discussion en cours, abandonnées non encore fermées comprises. */
  get activeCount(): number {
    return this.chats.size;
  }

  reject(requestId: Id, message: string, emit: AgentChatEmitter): void {
    emit(this.failed(requestId, "invalid_request", message));
  }

  async execute(
    connectionId: string,
    request: AgentChatRequest,
    emit: AgentChatEmitter,
  ): Promise<void> {
    const { requestId, agentId } = request;
    const refuse = (reason: AgentChatFailureReason, message: string) =>
      emit(this.failed(requestId, reason, message));

    if ([...this.chats].some((c) => !c.concluded && c.session.agentId === agentId)) {
      return refuse("agent_busy", "cet agent répond déjà à un message");
    }
    if (this.chats.size >= MAX_AGENT_CHATS_PER_BRIDGE) {
      return refuse("chat_limit", "trop de discussions en cours, réessayez dans un instant");
    }
    const cwd = this.officeDirectory(request.workingDirectory);
    if (cwd === null) return refuse("project_unavailable", "le dossier du bureau est inaccessible");

    let resolveConcluded: () => void = () => undefined;
    const concluded = new Promise<void>((resolve) => (resolveConcluded = resolve));
    const chat: Chat = {
      connectionId,
      session: { ...request, cwd },
      emit,
      abort: new AbortController(),
      reply: new StreamedReply(MAX_AGENT_CHAT_REPLY_LENGTH, MAX_AGENT_CHAT_DELTA_LENGTH),
      concluded: false,
      cancelTimer: () => undefined,
      cancelGrace: () => undefined,
      resolveConcluded,
    };
    this.chats.add(chat);
    chat.cancelTimer = this.deps.scheduler.schedule(AGENT_CHAT_TIMEOUT_MS, () =>
      this.conclude(
        chat,
        this.failed(requestId, "timeout", "l'agent n'a pas répondu à temps"),
        true,
      ),
    );
    this.run(chat);
    await concluded;
  }

  /** `agent.chat_cancel` : arrête la réponse en cours de cette connexion ; sinon ignorée. */
  cancel(connectionId: string, requestId: Id, emit: AgentChatEmitter): void {
    const chat = [...this.chats].find(
      (c) => c.connectionId === connectionId && c.session.requestId === requestId && !c.concluded,
    );
    if (!chat) return;
    const event = this.failed(requestId, "cancelled", "réponse interrompue");
    this.conclude(chat, event, true, emit);
  }

  /** La connexion est fermée : ses sessions s'arrêtent, rien n'est émis. */
  release(connectionId: string): void {
    for (const chat of [...this.chats]) {
      if (chat.connectionId === connectionId) this.conclude(chat, null, true);
    }
  }

  abort(): void {
    for (const chat of [...this.chats]) this.conclude(chat, null, true);
  }

  /**
   * Dossier du bureau, réel et dans la racine autorisée ; `null` sinon. Contrairement à une tâche,
   * une discussion ne le crée jamais.
   */
  private officeDirectory(workingDirectory: string): string | null {
    const { fs, workspaceRoot } = this.deps;
    if (workingDirectory.includes("\0")) return null;
    const root = fs.realPath(workspaceRoot);
    if (root === null) return null;
    const real = fs.realPath(path.resolve(root, workingDirectory));
    if (real === null || !isInside(root, real, path.sep) || !fs.isDirectory(real)) return null;
    return isSensitivePath(pathSegments(path.relative(root, real), path.sep)) ? null : real;
  }

  private run(chat: Chat): void {
    const guard = createAgentChatGuard(this.deps.fs, chat.session.cwd);
    let pending: Promise<AgentChatOutcome>;
    try {
      pending = this.deps.responder.respond(
        chat.session,
        {
          onText: (text) => this.onText(chat, text),
          // Demande conclue : plus aucun outil.
          decide: (tool, input) =>
            chat.concluded
              ? { allowed: false, reason: "la réponse est terminée" }
              : guard.decide(tool, input),
          visibleFiles: (files) => guard.visibleFiles(files),
        },
        chat.abort.signal,
      );
    } catch (error) {
      pending = Promise.reject(error);
    }
    void pending
      .then(
        (outcome) => this.onAnswer(chat, outcome),
        (error: unknown) => this.onError(chat, error),
      )
      // Fin réelle de la session : sa place se libère.
      .finally(() => {
        chat.cancelTimer();
        chat.cancelGrace();
        this.chats.delete(chat);
      });
  }

  private onText(chat: Chat, text: string): void {
    if (chat.concluded) return;
    for (const delta of chat.reply.push(text)) {
      chat.emit({ kind: "AgentChatDelta", requestId: chat.session.requestId, ...delta });
    }
    if (chat.reply.truncated) this.conclude(chat, this.done(chat, true), true);
  }

  private onAnswer(chat: Chat, outcome: AgentChatOutcome): void {
    if (chat.concluded) return;
    this.deps.authHealth?.accepted();
    const event =
      chat.reply.text === ""
        ? this.failed(chat.session.requestId, "execution_error", "l'agent a rendu une réponse vide")
        : this.done(chat, outcome.truncated === true, outcome.usage);
    this.conclude(chat, event, false);
  }

  private onError(chat: Chat, error: unknown): void {
    if (chat.concluded) return;
    const { requestId } = chat.session;
    const conclude = (reason: AgentChatFailureReason, message: string) =>
      this.conclude(chat, this.failed(requestId, reason, message), false);

    if (error instanceof AgentChatUsageLimitError) {
      return conclude("usage_limit", "limite d'utilisation de Claude atteinte");
    }
    // Message fixe côté app ; la cause reste dans le journal.
    this.deps.logger.error(`[discussion] échec de la réponse ${requestId}`, error);
    if (isNotSignedInError(error)) {
      void this.deps.authHealth?.rejected();
      return conclude("not_signed_in", NOT_SIGNED_IN_MESSAGE);
    }
    conclude("execution_error", "la session de discussion a échoué");
  }

  private done(chat: Chat, truncated: boolean, usage?: AgentChatOutcome["usage"]): AgentChatEvent {
    return {
      kind: "AgentChatDone",
      requestId: chat.session.requestId,
      text: chat.reply.text,
      truncated,
      ...(usage ? { usage } : {}),
    };
  }

  private failed(requestId: Id, reason: AgentChatFailureReason, message: string): AgentChatEvent {
    return { kind: "AgentChatFailed", requestId, reason, message };
  }

  /**
   * Termine la demande pour l'émetteur : un seul événement (aucun si `event` est nul), jamais deux.
   * `abandon` : la session est arrêtée et garde sa place jusqu'à sa fin réelle, avec un plafond.
   */
  private conclude(
    chat: Chat,
    event: AgentChatEvent | null,
    abandon: boolean,
    emit: AgentChatEmitter = chat.emit,
  ): void {
    if (chat.concluded) return;
    chat.concluded = true;
    chat.cancelTimer();
    if (event) emit(event);
    if (abandon) {
      chat.abort.abort();
      chat.cancelGrace = this.deps.scheduler.schedule(AGENT_CHAT_ABANDON_GRACE_MS, () =>
        this.chats.delete(chat),
      );
    } else {
      this.chats.delete(chat);
    }
    chat.resolveConcluded();
  }
}
