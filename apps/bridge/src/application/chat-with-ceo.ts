import {
  CEO_CHAT_TIMEOUT_MS,
  type CeoChatFailureReason,
  type CeoProposal,
  type Id,
} from "@open-space/shared/domain";
import { validateCeoProposal } from "../domain/ceo/chat/ceo-proposal";
import { validateCeoRecruitmentProposal } from "../domain/ceo/chat/ceo-recruitment-proposal";
import { validateCeoRoutineProposal } from "../domain/ceo/chat/ceo-routine-proposal";
import type { CeoChatRequest } from "../domain/ceo/chat/ceo-chat-request";
import { MAX_CEO_CHATS_PER_BRIDGE } from "../domain/ceo/chat/ceo-chat-limits";
import { CeoReplyBuilder } from "../domain/ceo/chat/ceo-reply";
import type { CeoChatEvent } from "../domain/ceo/chat/events";
import {
  CeoChatUsageLimitError,
  type CeoChatHooks,
  type CeoChatOutcome,
  type CeoChatResponder,
  type CeoProposalVerdict,
} from "./ports/ceo-chat-responder";
import { isNotSignedInError, NOT_SIGNED_IN_MESSAGE } from "../domain/sessions/not-signed-in";
import type { ClaudeAuthHealth } from "./ports/claude-auth-health";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";

export interface ChatWithCeoDeps {
  responder: CeoChatResponder;
  scheduler: Scheduler;
  logger: Logger;
  /** Authentification refusée retenue (#216). */
  authHealth?: ClaudeAuthHealth;
}

/** Réception des événements : l'émetteur de la commande, jamais une diffusion. */
export type CeoChatEmitter = (event: CeoChatEvent) => void;

/** Plafond de l'attente de fermeture d'une session abandonnée, avant libération de sa place. */
export const CEO_CHAT_ABANDON_GRACE_MS = 10_000;

/** Discussion en cours (ou abandonnée, dont la session n'a pas encore fini de se fermer). */
interface Chat {
  connectionId: string;
  request: CeoChatRequest;
  emit: CeoChatEmitter;
  abort: AbortController;
  reply: CeoReplyBuilder;
  proposal?: CeoProposal;
  /** Terminée pour l'émetteur : plus aucun événement, plus d'outil accepté. */
  concluded: boolean;
  cancelTimer: () => void;
  /** Annule le plafond d'attente d'une session abandonnée. */
  cancelGrace: () => void;
  resolveConcluded: () => void;
}

/**
 * Cas d'usage « discuter avec le CEO » (#126) : fait répondre le CEO à un message, au fil de
 * l'eau, avec une proposition éventuelle (tâche, routine ou recrutement). Une réponse à la fois par connexion et au plus
 * `MAX_CEO_CHATS_PER_BRIDGE` sur le bridge, indépendamment de la décision du CEO (`DecideCeo`), hors
 * pool de sessions et hors snapshot. Chaque demande démarrée se termine par exactement un
 * `CeoChatDone` ou `CeoChatFailed`, sauf à la fermeture de la connexion (arrêt silencieux).
 * Les événements ne vont qu'à l'émetteur. Rien n'est créé : la proposition n'est qu'une donnée.
 */
export class ChatWithCeo {
  private readonly chats = new Set<Chat>();

  constructor(private readonly deps: ChatWithCeoDeps) {}

  /** Refus d'une demande mal formée : aucune session. */
  reject(requestId: Id, message: string, emit: CeoChatEmitter): void {
    this.fail(emit, requestId, "invalid_request", message);
  }

  /** Sessions Claude du CEO en cours, abandonnées non encore fermées comprises. */
  get activeCount(): number {
    return this.chats.size;
  }

  /** Se termine quand la demande est conclue pour l'émetteur (la session peut finir de se fermer après). */
  async execute(
    connectionId: string,
    request: CeoChatRequest,
    emit: CeoChatEmitter,
  ): Promise<void> {
    const { requestId } = request;
    const chats = [...this.chats];
    if (chats.some((chat) => chat.connectionId === connectionId && !chat.concluded)) {
      this.fail(emit, requestId, "ceo_busy", "une réponse du CEO est déjà en cours");
      return;
    }
    if (chats.length >= MAX_CEO_CHATS_PER_BRIDGE) {
      this.fail(emit, requestId, "ceo_busy", "le CEO est occupé, réessayez dans un instant");
      return;
    }
    let resolveConcluded: () => void = () => undefined;
    const concluded = new Promise<void>((resolve) => (resolveConcluded = resolve));
    const chat: Chat = {
      connectionId,
      request,
      emit,
      abort: new AbortController(),
      reply: new CeoReplyBuilder(),
      concluded: false,
      cancelTimer: () => undefined,
      cancelGrace: () => undefined,
      resolveConcluded,
    };
    this.chats.add(chat);
    chat.cancelTimer = this.deps.scheduler.schedule(CEO_CHAT_TIMEOUT_MS, () =>
      this.conclude(
        chat,
        this.failed(requestId, "timeout", "le CEO n'a pas répondu à temps"),
        true,
      ),
    );
    this.run(chat);
    await concluded;
  }

  /** `ceo.chat_cancel` : arrête la réponse en cours de cette connexion ; sinon ignorée. */
  cancel(connectionId: string, requestId: Id, emit: CeoChatEmitter): void {
    const chat = [...this.chats].find(
      (candidate) =>
        candidate.connectionId === connectionId &&
        candidate.request.requestId === requestId &&
        !candidate.concluded,
    );
    if (!chat) return;
    this.conclude(chat, this.failed(requestId, "cancelled", "réponse interrompue"), true, emit);
  }

  /** La connexion est fermée : ses sessions s'arrêtent, rien n'est émis (personne ne l'écoute). */
  release(connectionId: string): void {
    for (const chat of [...this.chats]) {
      if (chat.connectionId === connectionId) this.conclude(chat, null, true);
    }
  }

  /** Arrêt du bridge : toutes les sessions s'arrêtent, rien n'est émis. */
  abort(): void {
    for (const chat of [...this.chats]) this.conclude(chat, null, true);
  }

  private run(chat: Chat): void {
    const hooks: CeoChatHooks = {
      onText: (text) => this.onText(chat, text),
      proposeTask: (raw) => this.onProposal(chat, raw, validateCeoProposal),
      proposeRoutine: (raw) => this.onProposal(chat, raw, validateCeoRoutineProposal),
      proposeRecruitment: (raw) => this.onProposal(chat, raw, validateCeoRecruitmentProposal),
    };
    let pending: Promise<CeoChatOutcome>;
    try {
      pending = this.deps.responder.respond(chat.request, hooks, chat.abort.signal);
    } catch (error) {
      pending = Promise.reject(error);
    }
    void pending
      .then(
        (outcome) => this.onAnswer(chat, outcome),
        (error: unknown) => this.onError(chat, error),
      )
      // Fin réelle de la session : sa place se libère (si elle n'était pas déjà rendue).
      .finally(() => {
        chat.cancelTimer();
        chat.cancelGrace();
        this.chats.delete(chat);
      });
  }

  private onText(chat: Chat, text: string): void {
    if (chat.concluded) return;
    const { requestId } = chat.request;
    for (const delta of chat.reply.push(text)) {
      chat.emit({ kind: "CeoChatDelta", requestId, seq: delta.seq, text: delta.text });
    }
    if (chat.reply.truncated) {
      // Réponse coupée à la borne : on la rend telle quelle et on arrête la session.
      this.conclude(chat, this.done(chat, true, undefined), true);
    }
  }

  private onProposal(
    chat: Chat,
    raw: unknown,
    validate: (
      raw: unknown,
      context: CeoChatRequest["context"],
    ) => { ok: true; proposal: CeoProposal } | { ok: false; message: string },
  ): CeoProposalVerdict {
    if (chat.concluded) return { accepted: false, message: "la réponse est terminée" };
    if (chat.proposal) {
      return {
        accepted: false,
        message: "une seule proposition (tâche, routine ou recrutement) par réponse",
      };
    }
    const verdict = validate(raw, chat.request.context);
    if (!verdict.ok) return { accepted: false, message: verdict.message };
    chat.proposal = verdict.proposal;
    chat.emit({
      kind: "CeoChatProposed",
      requestId: chat.request.requestId,
      proposal: verdict.proposal,
    });
    return { accepted: true };
  }

  private onAnswer(chat: Chat, outcome: CeoChatOutcome): void {
    if (chat.concluded) return;
    this.deps.authHealth?.accepted();
    if (chat.reply.text === "" && !chat.proposal) {
      this.conclude(
        chat,
        this.failed(chat.request.requestId, "execution_error", "le CEO a rendu une réponse vide"),
        false,
      );
      return;
    }
    this.conclude(chat, this.done(chat, outcome.truncated === true, outcome.usage), false);
  }

  private onError(chat: Chat, error: unknown): void {
    if (chat.concluded) return;
    const { requestId } = chat.request;
    if (error instanceof CeoChatUsageLimitError) {
      this.conclude(
        chat,
        this.failed(requestId, "usage_limit", "limite d'utilisation de Claude atteinte"),
        false,
      );
      return;
    }
    // Message fixe côté app ; la cause (SDK, réseau, authentification) reste dans le journal.
    this.deps.logger.error(`[ceo] échec de la discussion ${requestId}`, error);
    if (isNotSignedInError(error)) {
      void this.deps.authHealth?.rejected();
      this.conclude(chat, this.failed(requestId, "not_signed_in", NOT_SIGNED_IN_MESSAGE), false);
      return;
    }
    this.conclude(
      chat,
      this.failed(requestId, "execution_error", "la session du CEO a échoué"),
      false,
    );
  }

  private done(chat: Chat, truncated: boolean, usage: CeoChatOutcome["usage"]): CeoChatEvent {
    return {
      kind: "CeoChatDone",
      requestId: chat.request.requestId,
      text: chat.reply.text,
      truncated,
      ...(chat.proposal ? { proposal: chat.proposal } : {}),
      ...(usage ? { usage } : {}),
    };
  }

  private failed(requestId: Id, reason: CeoChatFailureReason, message: string): CeoChatEvent {
    return { kind: "CeoChatFailed", requestId, reason, message };
  }

  private fail(emit: CeoChatEmitter, requestId: Id, reason: CeoChatFailureReason, message: string) {
    emit(this.failed(requestId, reason, message));
  }

  /**
   * Termine la demande pour l'émetteur : un seul événement (aucun si `event` est nul), jamais deux.
   * `abandon` : la session est arrêtée ; elle garde sa place sur le bridge jusqu'à sa fin réelle, avec
   * un plafond pour qu'une session qui ne se ferme jamais ne bloque pas le CEO.
   */
  private conclude(
    chat: Chat,
    event: CeoChatEvent | null,
    abandon: boolean,
    emit: CeoChatEmitter = chat.emit,
  ): void {
    if (chat.concluded) return;
    chat.concluded = true;
    chat.cancelTimer();
    if (event) emit(event);
    if (abandon) {
      chat.abort.abort();
      chat.cancelGrace = this.deps.scheduler.schedule(CEO_CHAT_ABANDON_GRACE_MS, () =>
        this.chats.delete(chat),
      );
    } else {
      this.chats.delete(chat);
    }
    chat.resolveConcluded();
  }
}
