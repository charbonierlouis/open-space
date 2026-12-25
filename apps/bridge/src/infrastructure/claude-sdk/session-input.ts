import { randomUUID } from "node:crypto";
import type { SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Id } from "@open-space/shared/domain";

/** Capacité annoncée par la CLI qui suit la lecture de chaque message (`command_lifecycle`). */
const LIFECYCLE_CAPABILITY = "msg_lifecycle_v1";

/** Suite donnée par le moteur à un message : lu par l'agent, ou écarté sans avoir été lu. */
export interface SettledMessage {
  messageId: Id;
  read: boolean;
}

/**
 * Entrée en flux d'une session (#420) : la consigne de la tâche, puis les messages de l'utilisateur.
 * Reste ouverte tant que la session travaille : la fermer est ce qui laisse le moteur se terminer.
 */
export class SessionInput implements AsyncIterable<SDKUserMessage> {
  private readonly queue: SDKUserMessage[];
  /** Messages pas encore lus : identifiant du moteur (UUID) → identifiant de l'app. */
  private readonly unread = new Map<string, Id>();
  private closed = false;
  private wake: () => void = () => {};
  /** Le moteur annonce la lecture des messages ; sinon elle reste inconnue. */
  private tracksReading = false;

  constructor(prompt: string) {
    this.queue = [userMessage(prompt)];
  }

  /** `false` : entrée fermée, rien n'est transmis. */
  send(messageId: Id, text: string): boolean {
    if (this.closed) return false;
    const uuid = randomUUID();
    this.unread.set(uuid, messageId);
    // `client_composed` : ni mention `@fichier` ni commande développées par le moteur. Ne couvre pas un
    // message lu entre deux outils : le domaine (`toAgentText`) a déjà neutralisé le texte.
    this.queue.push({ ...userMessage(text), uuid, client_composed: true });
    this.wake();
    return true;
  }

  close(): void {
    this.closed = true;
    this.wake();
  }

  get hasUnread(): boolean {
    return this.unread.size > 0;
  }

  get readingTracked(): boolean {
    return this.tracksReading;
  }

  /** Observe un message du moteur ; rend la suite donnée à un message de l'utilisateur, s'il en parle. */
  observe(message: SDKMessage): SettledMessage | undefined {
    // Lu défensivement : `command_lifecycle` et `capabilities` ne sont pas typés par toutes les versions.
    const raw = message as unknown as Record<string, unknown>;
    if (raw.type === "system" && raw.subtype === "init") {
      this.tracksReading =
        Array.isArray(raw.capabilities) && raw.capabilities.includes(LIFECYCLE_CAPABILITY);
      return undefined;
    }
    if (raw.type !== "command_lifecycle" && raw.subtype !== "command_lifecycle") return undefined;
    const uuid = raw.command_uuid;
    if (typeof uuid !== "string" || raw.state === "queued") return undefined;
    const messageId = this.unread.get(uuid);
    if (messageId === undefined) return undefined;
    this.unread.delete(uuid);
    return { messageId, read: raw.state === "started" || raw.state === "completed" };
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<SDKUserMessage> {
    for (;;) {
      while (this.queue.length > 0) yield this.queue.shift()!;
      if (this.closed) return;
      await new Promise<void>((resolve) => (this.wake = resolve));
    }
  }
}

function userMessage(content: string): SDKUserMessage {
  return { type: "user", message: { role: "user", content }, parent_tool_use_id: null };
}
