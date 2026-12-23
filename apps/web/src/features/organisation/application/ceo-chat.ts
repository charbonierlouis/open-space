import {
  CEO_CHAT_TIMEOUT_MS,
  type CeoChatFailureReason,
  type CeoProposal,
  type Id,
} from "@open-space/shared/domain";
import {
  buildChatContext,
  composeChatRequest,
  describeChatFailure,
  type ChatRequest,
} from "../domain/ceo-chat";
import { MAX_USER_MESSAGE_LENGTH, type ConversationMessage } from "../domain/conversation";
import { err, ok, type Result } from "../domain/result";
import type { TaskView } from "../domain/task";
import type { CeoChatLink, CeoChatNotice } from "./ceo-chat-link";
import type { CompanyApiFailure } from "./company-api";
import type { ConversationApi, ProposalCorrections } from "./conversation-api";
import type { OrganisationApi } from "./organisation-api";
import type { ExchangeLock } from "./exchange-lock";
import type { ExchangeMemory } from "./exchange-memory";
import type { Clock, IdGenerator } from "./ports";
import type { RoutineApi } from "./routine-api";
import type { Scheduler } from "./task-execution";

/** Le CEO est-il joignable : ordinateur relié (et assistant à jour), non relié, ou assistant trop ancien. */
export type CeoChatAvailability = "available" | "offline" | "outdated";

/** Pourquoi une réponse n'est pas venue (en plus des raisons du protocole). */
export type ExchangeFailureReason =
  CeoChatFailureReason | "link_lost" | "not_saved" | "context_unavailable";

/**
 * L'échange en cours, celui du dernier message de l'utilisateur :
 *  - `preparing` : le contexte de l'entreprise est lu, la requête est composée ;
 *  - `queued` : message enregistré, l'ordinateur n'est pas relié, l'envoi attend ;
 *  - `writing` : le CEO écrit ; `text` est le texte au fil de l'eau (jamais enregistré) ;
 *  - `failed` : pas de réponse ; le message de l'utilisateur reste, on peut le renvoyer.
 */
export type Exchange =
  | { readonly phase: "preparing"; readonly messageId: Id }
  | { readonly phase: "queued"; readonly messageId: Id }
  | {
      readonly phase: "writing";
      readonly messageId: Id;
      readonly requestId: string;
      readonly text: string;
      readonly proposal: CeoProposal | null;
    }
  | {
      readonly phase: "failed";
      readonly messageId: Id;
      readonly reason: ExchangeFailureReason;
      readonly message: string;
      readonly canRetry: boolean;
    };

/** Réponse du CEO reçue mais pas enregistrée par le serveur. */
interface UnsavedReply {
  readonly exchange: Extract<Exchange, { phase: "writing" }>;
  readonly done: Extract<CeoChatNotice, { type: "done" }>;
}

export interface ProposalProgress {
  readonly busy: boolean;
  /** L'appel en cours est un refus : rien ne se crée. */
  readonly declining?: boolean;
  readonly error: string | null;
}

export interface CeoChatState {
  /** Chargement de l'historique à l'ouverture de la fenêtre. */
  readonly load: "idle" | "loading" | "ready" | "error";
  readonly loadError: string | null;
  readonly conversationId: Id | null;
  /** Du plus ancien au plus récent. */
  readonly messages: readonly ConversationMessage[];
  readonly hasMore: boolean;
  readonly loadingOlder: boolean;
  /** Réponses du CEO pas encore vues, comptées par le serveur (badge). */
  readonly unreadCount: number;
  readonly availability: CeoChatAvailability;
  readonly exchange: Exchange | null;
  /** Dernier refus d'envoi ou d'ouverture de conversation (le message n'est pas parti). */
  readonly sendError: string | null;
  /** Suivi des clics sur les cartes de proposition, par message. */
  readonly proposals: Readonly<Record<Id, ProposalProgress>>;
  /** Réponses dont la proposition n'était plus valable à l'enregistrement (retirée, texte conservé). */
  readonly lapsedProposals: readonly Id[];
}

/**
 * Marge au-delà de `CEO_CHAT_TIMEOUT_MS` avant de renoncer côté navigateur : le bridge arrête lui-même
 * la réponse et l'annonce (`timeout`) ; ce délai local n'est que le filet si rien ne vient (bridge figé).
 */
export const CEO_CHAT_LOCAL_MARGIN_MS = 10_000;

const UNAVAILABLE_MESSAGE = "Le serveur ne répond pas. Réessayez dans un instant.";
const SESSION_MESSAGE = "Votre session a expiré. Reconnectez-vous.";
const OTHER_TAB_MESSAGE = "Un autre onglet attend déjà la réponse du CEO.";
const LOAD_ERROR = "Impossible de charger l'historique de la discussion.";

function describe(failure: CompanyApiFailure): string {
  if (failure.kind === "rejected") return failure.message;
  return failure.kind === "unauthenticated" ? SESSION_MESSAGE : UNAVAILABLE_MESSAGE;
}

/** Fusion par id des messages connus et de la page lue, dans l'ordre d'écriture (`seq`). */
function mergeMessages(
  known: readonly ConversationMessage[],
  page: readonly ConversationMessage[],
): readonly ConversationMessage[] {
  const byId = new Map(known.map((message) => [message.id, message]));
  for (const message of page) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.seq - b.seq);
}

const isBusy = (exchange: Exchange | null): boolean =>
  exchange !== null && exchange.phase !== "failed";

export interface CeoChatDeps {
  conversation: ConversationApi;
  /** Lectures de l'entreprise, limitées à celle de l'utilisateur (#123). */
  organisation: Pick<OrganisationApi, "listOffices" | "listAgents" | "listCeoTeam" | "listTasks">;
  routines: Pick<RoutineApi, "list">;
  link: CeoChatLink;
  /** Un seul onglet reprend un message resté sans réponse. */
  lock: ExchangeLock;
  /** Messages abandonnés ou en échec : jamais renvoyés tout seuls (même après rechargement ou dans un autre onglet). */
  memory: ExchangeMemory;
  /** Délai local d'une réponse. */
  scheduler: Scheduler;
  ids: IdGenerator;
  clock: Clock;
  /** Fuseau horaire de l'utilisateur (nom IANA). */
  timeZone: () => string;
  /** Une tâche vient d'être créée par « Créer la tâche » : relire les tâches. */
  onTaskCreated?: (task: TaskView) => void;
  /** Un agent vient d'être recruté en acceptant une proposition : relire l'équipe. */
  onAgentHired?: () => void;
}

/**
 * Cas d'usage (navigateur) : la discussion avec le CEO. Le message est d'abord enregistré par le
 * serveur (même hors connexion), puis envoyé au bridge avec le contexte de l'entreprise ; la réponse
 * s'affiche au fil de l'eau SANS être enregistrée, et seul le texte final (`ceo.done`) l'est, avec sa
 * proposition éventuelle. Rien n'est créé sans clic : « Créer la tâche » passe par le serveur.
 * Un seul échange à la fois.
 */
export class CeoChat {
  private state: CeoChatState = {
    load: "idle",
    loadError: null,
    conversationId: null,
    messages: [],
    hasMore: false,
    loadingOlder: false,
    unreadCount: 0,
    availability: "offline",
    exchange: null,
    sendError: null,
    proposals: {},
    lapsedProposals: [],
  };
  private readonly listeners = new Set<() => void>();
  private nextBefore: number | null = null;
  private isOpen = false;
  private minimized = false;
  private sending = false;
  /** Verrou entre onglets tenu pendant l'échange (rendu dès qu'il n'y en a plus). */
  private lease: (() => void) | null = null;
  /** Délai local de la réponse en cours. */
  private cancelTimeout: (() => void) | null = null;
  /** Réponse reçue mais pas enregistrée : « Renvoyer » la ré-enregistre sans la redemander au CEO. */
  private unsaved: UnsavedReply | null = null;
  /** Invalide la préparation d'une requête devenue sans objet (annulation, nouvelle conversation). */
  private attempt = 0;

  constructor(private readonly deps: CeoChatDeps) {}

  getState(): CeoChatState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Commence à écouter le bridge ; renvoie l'arrêt. */
  start(): () => void {
    return this.deps.link.subscribe((notice) => this.onNotice(notice));
  }

  /** L'ordinateur est relié (ou non) : un envoi en attente part à la liaison. */
  setAvailability(availability: CeoChatAvailability): void {
    const was = this.state.availability;
    if (was === availability) return;
    this.set({ availability });
    const { exchange } = this.state;
    if (availability === "available" && exchange?.phase === "queued") {
      void this.dispatch(exchange.messageId);
    }
  }

  // --- Historique et non-lus ---------------------------------------------------------------------

  /** La fenêtre s'ouvre : charge l'historique et marque les réponses comme lues. */
  async open(): Promise<void> {
    this.isOpen = true;
    this.minimized = false;
    if (this.state.load !== "ready") this.set({ load: "loading", loadError: null });
    const page = await this.deps.conversation.history();
    if (!page.ok) {
      this.set({ load: "error", loadError: LOAD_ERROR });
      return;
    }
    this.nextBefore = page.value.nextBefore;
    const conversationId = page.value.conversationId ?? this.state.conversationId;
    this.set({
      load: "ready",
      loadError: null,
      conversationId,
      // Fusion par id : une réponse enregistrée pendant ce chargement n'est pas dans la page lue.
      messages:
        conversationId === this.state.conversationId
          ? mergeMessages(this.state.messages, page.value.messages)
          : page.value.messages,
      hasMore: page.value.nextBefore !== null,
      unreadCount: page.value.unreadCount,
    });
    await this.markRead();
    await this.resumePending();
  }

  close(): void {
    this.isOpen = false;
  }

  /**
   * Fenêtre réduite : elle reste ouverte mais ne se lit plus, les réponses qui arrivent comptent comme
   * non lues. Rouverte, ce qui a été reçu entre-temps est marqué lu.
   */
  setMinimized(minimized: boolean): void {
    if (this.minimized === minimized) return;
    this.minimized = minimized;
    if (!minimized && this.isOpen) void this.markRead();
  }

  private get reading(): boolean {
    return this.isOpen && !this.minimized;
  }

  /**
   * Le dernier message est de l'utilisateur et personne n'y répond (page rechargée, ordinateur non relié
   * à l'envoi) : il repart dès que l'ordinateur est relié (`queued` d'ici là). Rien si un échange (ou son
   * échec) est déjà affiché, si l'utilisateur a arrêté la réponse, ou si un autre onglet l'a déjà repris
   * (verrou) : cet onglet propose alors « Renvoyer ». Seule la fenêtre ouverte reprend, jamais le badge.
   */
  private async resumePending(): Promise<void> {
    const { exchange, messages, availability, conversationId } = this.state;
    const last = messages.at(-1);
    if (
      exchange !== null ||
      this.sending ||
      conversationId === null ||
      last?.author !== "user" ||
      availability === "outdated" ||
      this.deps.memory.wasGivenUp(last.id)
    ) {
      return;
    }
    const lease = await this.deps.lock.tryAcquire(conversationId);
    if (lease === null) return;
    // Pendant l'attente du verrou, un envoi ou une réponse a pu changer la discussion.
    if (this.state.exchange !== null || this.state.messages.at(-1)?.id !== last.id) {
      lease();
      return;
    }
    this.lease = lease;
    await this.dispatch(last.id);
  }

  /** Relit seulement le nombre de non-lus (badge de la barre), sans toucher à la discussion. */
  async refreshUnread(): Promise<void> {
    const page = await this.deps.conversation.history({ limit: 1 });
    if (page.ok) this.set({ unreadCount: page.value.unreadCount });
  }

  /** Charge les messages plus anciens (défilement vers le haut). */
  async loadOlder(): Promise<void> {
    if (this.nextBefore === null || this.state.loadingOlder) return;
    this.set({ loadingOlder: true });
    const page = await this.deps.conversation.history({ before: this.nextBefore });
    if (!page.ok) {
      this.set({ loadingOlder: false });
      return;
    }
    this.nextBefore = page.value.nextBefore;
    const known = new Set(this.state.messages.map((message) => message.id));
    this.set({
      loadingOlder: false,
      hasMore: page.value.nextBefore !== null,
      messages: [
        ...page.value.messages.filter((message) => !known.has(message.id)),
        ...this.state.messages,
      ],
    });
  }

  private async markRead(): Promise<void> {
    if (this.state.unreadCount === 0) return;
    const read = await this.deps.conversation.markRead();
    if (read.ok) this.set({ unreadCount: read.value.unreadCount });
  }

  // --- Un échange ----------------------------------------------------------------------------------

  /**
   * Enregistre le message de l'utilisateur puis l'envoie au CEO. `true` si le message est enregistré
   * (le champ peut se vider), `false` sinon (message vide, trop long, CEO indisponible, serveur).
   */
  async send(text: string): Promise<boolean> {
    if (this.sending || isBusy(this.state.exchange)) return false;
    if (this.state.availability === "outdated") {
      this.set({
        sendError: "Le CEO est indisponible : mettez à jour l'assistant pour lui écrire.",
      });
      return false;
    }
    const content = text.trim();
    if (content === "") return false;
    if (content.length > MAX_USER_MESSAGE_LENGTH) {
      this.set({ sendError: "Votre message dépasse 2 000 caractères." });
      return false;
    }
    this.sending = true;
    this.set({ sendError: null });
    // Le verrou se prend avant d'enregistrer le message quand la conversation est connue : un autre
    // onglet qui attend déjà la réponse du CEO la ferait payer deux fois.
    const knownId = this.state.conversationId;
    let lease = knownId === null ? null : await this.deps.lock.tryAcquire(knownId);
    if (knownId !== null && lease === null) {
      this.sending = false;
      this.set({ sendError: OTHER_TAB_MESSAGE });
      return false;
    }
    const saved = await this.deps.conversation.send(text);
    this.sending = false;
    if (!saved.ok) {
      lease?.();
      this.set({ sendError: describe(saved.error) });
      return false;
    }
    const { message, conversationId } = saved.value;
    if (lease !== null && conversationId !== knownId) {
      lease();
      lease = null;
    }
    lease ??= await this.deps.lock.tryAcquire(conversationId);
    this.set({
      conversationId,
      messages: this.withMessage(message),
      exchange: null,
    });
    if (lease === null) {
      // Première discussion : un autre onglet a pris le verrou pendant l'enregistrement. Le message est
      // enregistré (il ne peut plus être refusé) mais n'est pas envoyé : « Renvoyer » le repartira.
      this.set({ sendError: OTHER_TAB_MESSAGE });
      return true;
    }
    this.lease = lease;
    await this.dispatch(message.id);
    return true;
  }

  /**
   * Renvoie le message resté sans réponse (échec, ou rechargement de la page), sous le verrou entre
   * onglets : si un autre onglet répond déjà, rien n'est envoyé et l'utilisateur en est prévenu.
   */
  async retry(): Promise<void> {
    const { exchange, messages, availability, conversationId } = this.state;
    if (this.sending || isBusy(exchange) || availability === "outdated") return;
    const last = messages.at(-1);
    const target =
      exchange?.phase === "failed"
        ? exchange.canRetry
          ? exchange.messageId
          : null
        : last?.author === "user"
          ? last.id
          : null;
    if (target === null || conversationId === null) return;
    this.sending = true;
    const lease = await this.deps.lock.tryAcquire(conversationId);
    this.sending = false;
    if (lease === null) {
      this.set({ sendError: OTHER_TAB_MESSAGE });
      return;
    }
    // Pendant l'attente du verrou, la discussion a pu changer (envoi, nouvelle conversation).
    if (this.state.exchange !== exchange || this.state.conversationId !== conversationId) {
      lease();
      return;
    }
    this.set({ sendError: null });
    this.lease = lease;
    if (exchange?.phase === "failed" && exchange.reason === "not_saved" && this.unsaved) {
      await this.resaveReply(this.unsaved);
      return;
    }
    await this.dispatch(target);
  }

  /** La réponse du CEO est déjà là : on ne redemande pas au CEO, on l'enregistre de nouveau (même requête). */
  private async resaveReply(unsaved: UnsavedReply): Promise<void> {
    this.set({ exchange: unsaved.exchange });
    await this.record(unsaved.exchange, unsaved.done);
  }

  /** « Arrêter » : demande l'arrêt de la réponse ; le texte partiel n'est jamais enregistré. */
  cancel(): void {
    const { exchange } = this.state;
    if (!exchange) return;
    if (exchange.phase === "writing") {
      // « Arrêter » rend toujours la main tout de suite : le bridge est prévenu s'il est joignable, mais
      // on n'attend pas son accusé (un bridge figé ou un lien perdu n'en enverra pas). La réponse qui
      // arriverait ensuite est ignorée et le message n'est pas renvoyé tout seul à la réouverture.
      this.deps.memory.giveUp(exchange.messageId);
      this.deps.link.cancel(exchange.requestId);
      this.set({ exchange: null });
    } else if (exchange.phase === "queued" || exchange.phase === "preparing") {
      this.attempt += 1;
      this.set({ exchange: this.failure(exchange.messageId, "cancelled") });
    }
  }

  /** « Nouvelle conversation » : l'ancienne est conservée côté serveur, l'écran repart de zéro. */
  async startNewConversation(): Promise<void> {
    const started = await this.deps.conversation.startNew();
    if (!started.ok) {
      this.set({ sendError: "Impossible d'ouvrir une nouvelle conversation. Réessayez." });
      return;
    }
    const { exchange } = this.state;
    this.attempt += 1;
    this.unsaved = null;
    this.nextBefore = null;
    this.set({
      conversationId: started.value.conversationId,
      messages: [],
      hasMore: false,
      unreadCount: 0,
      exchange: null,
      sendError: null,
      proposals: {},
      lapsedProposals: [],
    });
    if (exchange?.phase === "writing") this.deps.link.cancel(exchange.requestId);
  }

  private async dispatch(messageId: Id): Promise<void> {
    const attempt = ++this.attempt;
    if (this.state.availability !== "available") {
      this.set({ exchange: { phase: "queued", messageId } });
      return;
    }
    this.set({ exchange: { phase: "preparing", messageId } });
    const prepared = await this.prepare(messageId);
    if (this.attempt !== attempt) return;
    if (!prepared.ok) {
      this.set({ exchange: this.failure(messageId, "context_unavailable") });
      return;
    }
    const request = prepared.value;
    const sent = this.deps.link.send(request);
    this.set({
      exchange: sent
        ? { phase: "writing", messageId, requestId: request.requestId, text: "", proposal: null }
        : { phase: "queued", messageId },
    });
    if (sent) this.armTimeout(request.requestId);
  }

  /** Filet local : sans fin de réponse après le délai du bridge (plus une marge), l'échange échoue en `timeout`. */
  private armTimeout(requestId: string): void {
    this.cancelTimeout?.();
    this.cancelTimeout = this.deps.scheduler.schedule(
      CEO_CHAT_TIMEOUT_MS + CEO_CHAT_LOCAL_MARGIN_MS,
      () => {
        const { exchange } = this.state;
        if (exchange?.phase !== "writing" || exchange.requestId !== requestId) return;
        this.deps.link.cancel(requestId);
        this.set({ exchange: this.failure(exchange.messageId, "timeout") });
      },
    );
  }

  /** Lit l'entreprise (bureaux, équipe, tâches, routines) et compose la requête `ceo.message`. */
  private async prepare(messageId: Id): Promise<Result<ChatRequest, "unavailable">> {
    const { conversation, organisation, routines } = this.deps;
    const [window, offices, agents, team, tasks, routineList] = await Promise.all([
      conversation.context(),
      organisation.listOffices(),
      organisation.listAgents(),
      organisation.listCeoTeam(),
      organisation.listTasks(),
      routines.list(),
    ]);
    if (!window.ok || !offices.ok || !agents.ok || !team.ok || !tasks.ok) return err("unavailable");
    const context = buildChatContext({
      now: this.deps.clock.now(),
      timeZone: this.deps.timeZone(),
      offices: offices.value,
      team: team.value,
      agents: agents.value,
      tasks: tasks.value.tasks,
      // Sans routines lisibles, le CEO répond quand même avec le reste.
      routines: routineList.ok ? routineList.value : [],
      tasksTruncated: tasks.value.truncated,
      // Illisibles, les routines ne sont pas « aucune » : le CEO doit savoir que la liste est incomplète.
      routinesTruncated: !routineList.ok,
    });
    const request = composeChatRequest({
      requestId: this.deps.ids.newId(),
      messageId,
      window: window.value,
      context,
      model: agents.value.find((agent) => agent.kind === "ceo")?.model ?? "",
      fits: (candidate) => this.deps.link.fits(candidate),
    });
    return request ? ok(request) : err("unavailable");
  }

  private onNotice(notice: CeoChatNotice): void {
    const { exchange } = this.state;
    if (notice.type === "unlinked") {
      if (exchange?.phase === "writing") {
        this.set({ exchange: this.failure(exchange.messageId, "link_lost") });
      }
      return;
    }
    if (exchange?.phase !== "writing" || exchange.requestId !== notice.requestId) return;
    switch (notice.type) {
      case "delta":
        this.set({ exchange: { ...exchange, text: exchange.text + notice.text } });
        return;
      case "proposal":
        this.set({ exchange: { ...exchange, proposal: notice.proposal } });
        return;
      case "failed":
        this.set({
          exchange:
            notice.reason === "cancelled" ? null : this.failure(exchange.messageId, notice.reason),
        });
        return;
      case "done":
        // Réponse reçue : le délai ne doit pas couper l'enregistrement.
        this.cancelTimeout?.();
        this.cancelTimeout = null;
        void this.record(exchange, notice);
        return;
    }
  }

  /** `ceo.done` fait foi : son texte et sa proposition sont enregistrés tels quels. */
  private async record(
    exchange: Extract<Exchange, { phase: "writing" }>,
    done: Extract<CeoChatNotice, { type: "done" }>,
  ): Promise<void> {
    const { conversationId } = this.state;
    if (conversationId === null) return;
    this.unsaved = null;
    const saved = await this.deps.conversation.recordReply({
      conversationId,
      requestId: exchange.requestId,
      content: done.text,
      proposal: done.proposal,
    });
    // Nouvelle conversation, annulation ou autre échange entre-temps : cette réponse n'a plus d'objet.
    const current = this.state.exchange;
    if (current?.phase !== "writing" || current.requestId !== exchange.requestId) return;
    if (!saved.ok) {
      const closed = saved.error.kind === "rejected" && saved.error.code === "conversation_closed";
      if (!closed) this.unsaved = { exchange, done };
      this.set({ exchange: closed ? null : this.failure(exchange.messageId, "not_saved") });
      return;
    }
    const { message, proposalDropped } = saved.value;
    this.unsaved = null;
    this.set({
      messages: this.withMessage(message),
      exchange: null,
      unreadCount: this.reading ? this.state.unreadCount : this.state.unreadCount + 1,
      ...(proposalDropped && { lapsedProposals: [...this.state.lapsedProposals, message.id] }),
    });
    if (this.reading) await this.deps.conversation.markRead(message.seq);
  }

  /** Un échec n'est jamais renvoyé tout seul (même dans un autre onglet) : il est retenu avant que le verrou soit rendu. */
  private failure(messageId: Id, reason: ExchangeFailureReason): Exchange {
    this.deps.memory.giveUp(messageId);
    const known: Partial<Record<ExchangeFailureReason, string>> = {
      link_lost: "La connexion avec votre ordinateur a été perdue. Renvoyez votre message.",
      not_saved: "La réponse du CEO n'a pas pu être enregistrée. Renvoyez votre message.",
      context_unavailable:
        "Les données de l'entreprise n'ont pas pu être lues. Renvoyez votre message.",
    };
    const described =
      reason === "link_lost" || reason === "not_saved" || reason === "context_unavailable"
        ? { message: known[reason] ?? "", canRetry: true }
        : describeChatFailure(reason);
    return { phase: "failed", messageId, reason, ...described };
  }

  // --- Propositions de tâche -----------------------------------------------------------------------

  /** Accepte la proposition (avec les corrections de « Modifier » pour une tâche) : le serveur crée. */
  async accept(messageId: Id, corrections?: ProposalCorrections): Promise<void> {
    if (this.state.proposals[messageId]?.busy) return;
    this.setProposal(messageId, { busy: true, error: null });
    const result = await this.deps.conversation.accept(messageId, corrections);
    if (!result.ok) {
      this.setProposal(messageId, { busy: false, error: describe(result.error) });
      return;
    }
    const { message, task } = result.value;
    this.replaceMessage(message);
    this.setProposal(messageId, { busy: false, error: null });
    if (task) this.deps.onTaskCreated?.(task);
    if (message.proposal && "recruitment" in message.proposal) this.deps.onAgentHired?.();
  }

  /** « Non merci » ou « Refuser » : rien ne sera créé. */
  async decline(messageId: Id): Promise<void> {
    if (this.state.proposals[messageId]?.busy) return;
    this.setProposal(messageId, { busy: true, declining: true, error: null });
    const result = await this.deps.conversation.decline(messageId);
    if (!result.ok) {
      this.setProposal(messageId, { busy: false, error: describe(result.error) });
      return;
    }
    this.replaceMessage(result.value);
    this.setProposal(messageId, { busy: false, error: null });
  }

  // --- État ----------------------------------------------------------------------------------------

  private withMessage(message: ConversationMessage): readonly ConversationMessage[] {
    return this.state.messages.some((known) => known.id === message.id)
      ? this.state.messages
      : [...this.state.messages, message];
  }

  private replaceMessage(message: ConversationMessage): void {
    this.set({
      messages: this.state.messages.map((known) => (known.id === message.id ? message : known)),
    });
  }

  private setProposal(messageId: Id, progress: ProposalProgress): void {
    this.set({ proposals: { ...this.state.proposals, [messageId]: progress } });
  }

  private set(patch: Partial<CeoChatState>): void {
    this.state = { ...this.state, ...patch };
    // Plus d'échange en cours : le délai et le verrou entre onglets ne servent plus.
    if (this.state.exchange?.phase !== "writing") {
      this.cancelTimeout?.();
      this.cancelTimeout = null;
    }
    if (!isBusy(this.state.exchange)) {
      this.lease?.();
      this.lease = null;
    }
    for (const listener of [...this.listeners]) listener();
  }
}
