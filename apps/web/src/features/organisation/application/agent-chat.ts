import {
  AGENT_CHAT_TIMEOUT_MS,
  MAX_AGENT_CHAT_MESSAGE_LENGTH,
  type Id,
} from "@open-space/shared/domain";
import {
  composeAgentChatRequest,
  withNewerMessages,
  type AgentChatConversation,
  type AgentChatExchangeFailure,
  type AgentChatMessage,
} from "../domain/agent-chat";
import type { AgentChatLink, AgentChatNotice } from "./agent-chat-link";
import type { AgentConversationApi } from "./agent-conversation-api";
import type { CompanyApiFailure } from "./company-api";
import type { IdGenerator } from "./ports";
import type { Scheduler } from "./task-execution";

/** Au-delà du délai du bridge : filet local si sa fin n'arrive jamais. */
export const AGENT_CHAT_LOCAL_MARGIN_MS = 10_000;

/** L'échange en cours, celui du dernier message de l'utilisateur. */
export type AgentExchange =
  | { readonly phase: "preparing" }
  | { readonly phase: "writing"; readonly requestId: string; readonly text: string }
  | {
      readonly phase: "failed";
      readonly reason: AgentChatExchangeFailure;
      /** La réponse reçue mais pas enregistrée. */
      readonly text?: string;
    };

export interface AgentChatState {
  readonly load: "idle" | "loading" | "ready" | "error";
  readonly conversationId: Id | null;
  /** Ancienne conversation relue ; `null` : celle en cours. */
  readonly viewing: Id | null;
  /** Messages affichés (conversation en cours ou relue). */
  readonly messages: readonly AgentChatMessage[];
  readonly nextBefore: number | null;
  /** Anciennes conversations ; `null` : la liste n'est pas affichée. */
  readonly history: readonly AgentChatConversation[] | null;
  readonly exchange: AgentExchange | null;
  readonly error: string | null;
}

export const IDLE_AGENT_CHAT: AgentChatState = {
  load: "idle",
  conversationId: null,
  viewing: null,
  messages: [],
  nextBefore: null,
  history: null,
  exchange: null,
  error: null,
};

export interface AgentChatDeps {
  readonly api: AgentConversationApi;
  readonly link: AgentChatLink;
  readonly ids: IdGenerator;
  readonly scheduler: Scheduler;
}

const UNAVAILABLE_MESSAGE = "Le service est indisponible. Réessayez.";
const messageOf = (failure: CompanyApiFailure): string =>
  failure.kind === "rejected" ? failure.message : UNAVAILABLE_MESSAGE;

/** La discussion avec UN agent. Elle vit plus longtemps que la fenêtre : la réponse continue. */
export class AgentChatSession {
  private state: AgentChatState = IDLE_AGENT_CHAT;
  private readonly listeners = new Set<() => void>();
  private cancelTimeout: (() => void) | null = null;
  /** Numéro de la demande en cours : une préparation dépassée (arrêt, reprise) n'envoie rien. */
  private attempt = 0;
  /** Numéro du dernier chargement : la réponse d'un chargement dépassé est ignorée. */
  private loads = 0;
  private sending = false;

  constructor(
    readonly agentId: Id,
    private readonly deps: AgentChatDeps,
    private readonly changed: () => void,
  ) {}

  getState(): AgentChatState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private set(patch: Partial<AgentChatState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
    this.changed();
  }

  get writing(): boolean {
    const phase = this.state.exchange?.phase;
    return phase === "preparing" || phase === "writing";
  }

  /** Charge (ou relit) la conversation en cours. */
  async open(): Promise<void> {
    const load = ++this.loads;
    const { conversationId, viewing, messages, nextBefore } = this.state;
    this.set({
      load: this.state.load === "ready" && viewing === null ? "ready" : "loading",
      viewing: null,
      history: null,
      // Au retour d'une ancienne conversation, ses messages ne passent pas pour ceux en cours.
      messages: messages.filter((message) => message.conversationId === conversationId),
      nextBefore: viewing === null ? nextBefore : null,
      error: null,
    });
    const page = await this.deps.api.history(this.agentId);
    if (load !== this.loads) return;
    if (!page.ok) {
      this.set({ load: "error", error: messageOf(page.error) });
      return;
    }
    const current = this.state.conversationId;
    if (current !== conversationId && current !== page.value.conversationId) {
      // Un message envoyé entre-temps a ouvert une conversation que cette page ne connaît pas.
      this.set({ load: "ready" });
      return;
    }
    this.set({
      load: "ready",
      conversationId: page.value.conversationId,
      messages: withNewerMessages(page.value, this.state.messages),
      nextBefore: page.value.nextBefore,
    });
  }

  async loadOlder(): Promise<void> {
    const { nextBefore, viewing } = this.state;
    if (nextBefore === null) return;
    const load = this.loads;
    const page = await this.deps.api.history(this.agentId, {
      before: nextBefore,
      ...(viewing ? { conversationId: viewing } : {}),
    });
    if (load !== this.loads) return;
    if (!page.ok) {
      this.set({ error: messageOf(page.error) });
      return;
    }
    if (this.state.nextBefore !== nextBefore) return;
    this.set({
      messages: [...page.value.messages, ...this.state.messages],
      nextBefore: page.value.nextBefore,
    });
  }

  /** `true` si le message est enregistré (le champ peut se vider). */
  async send(text: string): Promise<boolean> {
    const content = text.trim();
    if (
      content.length < 1 ||
      content.length > MAX_AGENT_CHAT_MESSAGE_LENGTH ||
      this.sending ||
      this.writing ||
      this.state.viewing !== null
    ) {
      return false;
    }
    this.sending = true;
    try {
      this.set({ error: null });
      const sent = await this.deps.api.send(this.agentId, content);
      if (!sent.ok) {
        this.set({ error: messageOf(sent.error) });
        return false;
      }
      const { conversationId } = sent.value;
      this.set({
        conversationId,
        // Une ancienne conversation ouverte entre-temps garde ses propres messages.
        ...(this.state.viewing === null
          ? {
              load: "ready",
              messages: [
                ...this.state.messages.filter(
                  (m) => m.conversationId === conversationId && m.id !== sent.value.id,
                ),
                sent.value,
              ],
            }
          : {}),
      });
      void this.ask();
      return true;
    } finally {
      this.sending = false;
    }
  }

  /** Renvoie le dernier message, ou réenregistre une réponse déjà reçue. */
  async retry(): Promise<void> {
    const { exchange } = this.state;
    if (this.writing) return;
    if (exchange?.phase === "failed" && exchange.text !== undefined) {
      await this.save(exchange.text);
      return;
    }
    await this.ask();
  }

  cancel(): void {
    const { exchange } = this.state;
    if (!this.writing) return;
    if (exchange?.phase === "writing") this.deps.link.cancel(exchange.requestId);
    this.fail("cancelled");
  }

  receive(notice: AgentChatNotice): void {
    const { exchange } = this.state;
    if (exchange?.phase !== "writing") return;
    if (notice.type === "unlinked") {
      this.fail("link_lost");
      return;
    }
    if (notice.requestId !== exchange.requestId) return;
    switch (notice.type) {
      case "delta":
        this.set({ exchange: { ...exchange, text: exchange.text + notice.text } });
        break;
      case "done":
        this.clearTimeout();
        void this.save(notice.text, exchange.requestId);
        break;
      case "failed":
        this.fail(notice.reason);
        break;
    }
  }

  async startNew(): Promise<void> {
    this.cancel();
    const started = await this.deps.api.startNew(this.agentId);
    if (!started.ok) {
      this.set({ error: messageOf(started.error) });
      return;
    }
    this.loads += 1;
    this.set({
      load: "ready",
      conversationId: null,
      viewing: null,
      history: null,
      messages: [],
      nextBefore: null,
      exchange: null,
      error: null,
    });
  }

  async showHistory(): Promise<void> {
    const load = this.loads;
    const listed = await this.deps.api.list(this.agentId);
    if (load !== this.loads) return;
    if (!listed.ok) {
      this.set({ error: messageOf(listed.error) });
      return;
    }
    this.set({ history: listed.value.conversations, error: null });
  }

  /** Relit une conversation ; celle en cours reprend la discussion. */
  async view(conversationId: Id): Promise<void> {
    if (conversationId === this.state.conversationId) return this.open();
    const load = ++this.loads;
    this.set({ error: null });
    const page = await this.deps.api.history(this.agentId, { conversationId });
    if (load !== this.loads) return;
    if (!page.ok) {
      this.set({ error: messageOf(page.error) });
      return;
    }
    this.set({
      viewing: conversationId,
      history: null,
      messages: page.value.messages,
      nextBefore: page.value.nextBefore,
      error: null,
    });
  }

  /** Suppression définitive (confirmée par l'interface). */
  async remove(conversationId: Id): Promise<void> {
    const current = conversationId === this.state.conversationId;
    if (current) this.cancel();
    this.set({ error: null });
    const removed = await this.deps.api.remove(this.agentId, conversationId);
    if (!removed.ok) {
      this.set({ error: messageOf(removed.error) });
      return;
    }
    if (current) this.set({ conversationId: null, messages: [], nextBefore: null, exchange: null });
    await this.open();
  }

  private async ask(): Promise<void> {
    const attempt = ++this.attempt;
    this.set({ exchange: { phase: "preparing" } });
    const context = await this.deps.api.context(this.agentId);
    if (attempt !== this.attempt) return;
    const requestId = this.deps.ids.newId();
    // Une conversation ouverte entre-temps ailleurs ne doit pas recevoir la réponse.
    const request =
      context.ok && context.value.conversationId === this.state.conversationId
        ? composeAgentChatRequest(context.value, { requestId, agentId: this.agentId })
        : null;
    if (!request) return this.fail("context_unavailable");
    if (!this.deps.link.send(request)) return this.fail("link_lost");
    this.cancelTimeout = this.deps.scheduler.schedule(
      AGENT_CHAT_TIMEOUT_MS + AGENT_CHAT_LOCAL_MARGIN_MS,
      () => {
        this.deps.link.cancel(requestId);
        this.fail("timeout");
      },
    );
    this.set({ exchange: { phase: "writing", requestId, text: "" } });
  }

  /** La réponse reste affichée (« en cours ») jusqu'à son enregistrement. */
  private async save(text: string, requestId = this.deps.ids.newId()): Promise<void> {
    const conversationId = this.state.conversationId;
    if (conversationId === null) return;
    const attempt = ++this.attempt;
    this.set({ exchange: { phase: "writing", requestId, text } });
    const saved = await this.deps.api.recordReply(this.agentId, {
      conversationId,
      requestId,
      content: text,
    });
    if (attempt !== this.attempt) return;
    if (!saved.ok) {
      this.set({ exchange: { phase: "failed", reason: "not_saved", text } });
      return;
    }
    const shown = this.state.viewing === null;
    this.set({
      exchange: null,
      messages:
        shown && !this.state.messages.some(({ id }) => id === saved.value.id)
          ? [...this.state.messages, saved.value]
          : this.state.messages,
    });
  }

  private clearTimeout(): void {
    this.cancelTimeout?.();
    this.cancelTimeout = null;
  }

  private fail(reason: AgentChatExchangeFailure): void {
    this.attempt += 1;
    this.clearTimeout();
    this.set({ exchange: { phase: "failed", reason } });
  }
}

/** Les discussions de l'onglet, une par agent. */
export class AgentChats {
  private readonly sessions = new Map<Id, AgentChatSession>();
  private readonly listeners = new Set<() => void>();
  private writing: readonly Id[] = [];
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly deps: AgentChatDeps) {}

  for(agentId: Id): AgentChatSession {
    this.start();
    let session = this.sessions.get(agentId);
    if (!session) {
      session = new AgentChatSession(agentId, this.deps, () => this.refresh());
      this.sessions.set(agentId, session);
    }
    return session;
  }

  /** Écoute le lien ; renvoie l'arrêt. */
  start(): () => void {
    this.unsubscribe ??= this.deps.link.subscribe((notice) => {
      for (const session of this.sessions.values()) session.receive(notice);
    });
    return () => {
      this.unsubscribe?.();
      this.unsubscribe = null;
    };
  }

  /** Agents qui rédigent une réponse (référence stable tant que la liste ne change pas). */
  writingAgentIds(): readonly Id[] {
    return this.writing;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private refresh(): void {
    const next = [...this.sessions.values()].filter((s) => s.writing).map((s) => s.agentId);
    if (next.length === this.writing.length && next.every((id, i) => id === this.writing[i]))
      return;
    this.writing = next;
    for (const listener of [...this.listeners]) listener();
  }
}
