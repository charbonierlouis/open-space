import {
  MAX_AGENT_CHAT_INSTRUCTIONS_LENGTH,
  MAX_AGENT_CHAT_TASK_RESULT_LENGTH,
  MAX_AGENT_CHAT_TASKS,
  type AgentChatProfile,
  type AgentChatTask,
  type AgentChatTurn,
  type Id,
} from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import {
  appendAgentMessage,
  endAgentConversation,
  startAgentConversation,
  type AgentConversation,
  type AgentMessage,
  type AgentMessageAuthor,
} from "../domain/agent-conversation";
import { renderSessionPrompt } from "../domain/agent-prompt";
import { ensureAgentNotCeo } from "../domain/ceo";
import { buildContextWindow, compactConversation } from "../domain/conversation-context";
import { conflict, notFound, type OrganisationError } from "../domain/errors";
import { hasProject } from "../domain/office";
import { ok, type Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";

/** Taille maximale d'une page de messages ou de conversations. */
export const MAX_AGENT_CONVERSATION_PAGE = 50;

const pageSize = (limit: number | undefined): number =>
  Math.min(Math.max(limit ?? MAX_AGENT_CONVERSATION_PAGE, 1), MAX_AGENT_CONVERSATION_PAGE);

type Outcome<T> = Promise<Result<T, OrganisationError>>;

/** L'agent avec qui l'on peut discuter : de l'entreprise, et pas le CEO (il a sa discussion). */
async function chattingAgent(tx: OrganisationTransaction, agentId: Id): Outcome<Agent> {
  const agent = await tx.agents.get(agentId);
  if (!agent) return notFound("Agent introuvable.");
  const allowed = ensureAgentNotCeo(agent);
  return allowed.ok ? ok(agent) : allowed;
}

/** Une conversation n'existe que pour SON agent : celle d'un autre est introuvable. */
const ownedBy = (
  conversation: AgentConversation | null,
  agentId: Id,
): Result<AgentConversation, OrganisationError> =>
  conversation?.agentId === agentId ? ok(conversation) : notFound("Conversation introuvable.");

/** Écrit le message, puis fait passer dans le résumé ce qui sort de la fenêtre de contexte. */
async function record(
  tx: OrganisationTransaction,
  ids: IdGenerator,
  clock: Clock,
  conversation: AgentConversation,
  input: { author: AgentMessageAuthor; content: string; requestId?: string },
): Outcome<{ conversation: AgentConversation; message: AgentMessage }> {
  const now = clock.now();
  const appended = appendAgentMessage(conversation, { id: ids.newId(), now }, input);
  if (!appended.ok) return appended;
  await tx.agentConversations.save(appended.value.conversation);
  await tx.agentConversations.saveMessage(appended.value.message);
  const unsummarized = await tx.agentConversations.listMessagesAfter(
    conversation.id,
    conversation.summarizedThrough,
  );
  const compacted = compactConversation(appended.value.conversation, unsummarized, now);
  if (compacted !== appended.value.conversation) await tx.agentConversations.save(compacted);
  return ok({ conversation: compacted, message: appended.value.message });
}

/** Messages de la conversation ouverte, ou d'une ancienne (`conversationId`), par page. */
export class GetAgentConversation {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(input: { agentId: Id; conversationId?: Id; before?: number; limit?: number }): Outcome<{
    conversation: AgentConversation | null;
    messages: AgentMessage[];
    nextBefore: number | null;
  }> {
    return this.uow.run(async (tx) => {
      const agent = await chattingAgent(tx, input.agentId);
      if (!agent.ok) return agent;
      let conversation: AgentConversation | null;
      if (input.conversationId === undefined) {
        conversation = await tx.agentConversations.getActive(input.agentId);
      } else {
        const found = ownedBy(await tx.agentConversations.get(input.conversationId), input.agentId);
        if (!found.ok) return found;
        conversation = found.value;
      }
      if (!conversation) return ok({ conversation: null, messages: [], nextBefore: null });
      const newestFirst = await tx.agentConversations.listMessagesBefore(conversation.id, {
        ...(input.before === undefined ? {} : { before: input.before }),
        limit: pageSize(input.limit),
      });
      const messages = newestFirst.reverse();
      const first = messages[0];
      return ok({
        conversation,
        messages,
        nextBefore: first && first.seq > 1 ? first.seq : null,
      });
    });
  }
}

/** Conversations d'un agent, de la plus récente à la plus ancienne ; `before` : date de création. */
export class ListAgentConversations {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(input: {
    agentId: Id;
    before?: number;
    limit?: number;
  }): Outcome<{ conversations: AgentConversation[]; nextBefore: number | null }> {
    return this.uow.run(async (tx) => {
      const agent = await chattingAgent(tx, input.agentId);
      if (!agent.ok) return agent;
      const limit = pageSize(input.limit);
      const found = await tx.agentConversations.list(input.agentId, {
        ...(input.before === undefined ? {} : { before: input.before }),
        limit: limit + 1,
      });
      const conversations = found.slice(0, limit);
      return ok({
        conversations,
        nextBefore: found.length > limit ? conversations[limit - 1]!.createdAt : null,
      });
    });
  }
}

/** Message de l'utilisateur : la conversation s'ouvre au premier. */
export class RecordAgentChatMessage {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: {
    agentId: Id;
    content: string;
  }): Outcome<{ conversation: AgentConversation; message: AgentMessage }> {
    return this.uow.run(async (tx) => {
      const agent = await chattingAgent(tx, input.agentId);
      if (!agent.ok) return agent;
      await tx.agentConversations.lockActivation(input.agentId);
      const active =
        (await tx.agentConversations.getActiveForUpdate(input.agentId)) ??
        startAgentConversation(input.agentId, { id: this.ids.newId(), now: this.clock.now() });
      return record(tx, this.ids, this.clock, active, {
        author: "user",
        content: input.content,
      });
    });
  }
}

/** Réponse de l'agent (rapportée par le navigateur), idempotente par `requestId`. */
export class RecordAgentChatReply {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: {
    agentId: Id;
    conversationId: Id;
    requestId: string;
    content: string;
  }): Outcome<{ conversation: AgentConversation; message: AgentMessage }> {
    return this.uow.run(async (tx) => {
      const agent = await chattingAgent(tx, input.agentId);
      if (!agent.ok) return agent;
      const found = ownedBy(
        await tx.agentConversations.getForUpdate(input.conversationId),
        input.agentId,
      );
      if (!found.ok) return found;
      const existing = await tx.agentConversations.findReply(input.conversationId, input.requestId);
      if (existing) return ok({ conversation: found.value, message: existing });
      return record(tx, this.ids, this.clock, found.value, {
        author: "agent",
        content: input.content,
        requestId: input.requestId,
      });
    });
  }
}

/** « Nouvelle conversation » : l'ouverte est terminée (conservée) ; une vide est réutilisée. */
export class StartNewAgentConversation {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: { agentId: Id }): Outcome<AgentConversation> {
    return this.uow.run(async (tx) => {
      const agent = await chattingAgent(tx, input.agentId);
      if (!agent.ok) return agent;
      await tx.agentConversations.lockActivation(input.agentId);
      const active = await tx.agentConversations.getActiveForUpdate(input.agentId);
      if (active && active.lastSeq === 0) return ok(active);
      const now = this.clock.now();
      if (active) await tx.agentConversations.save(endAgentConversation(active, now));
      const fresh = startAgentConversation(input.agentId, { id: this.ids.newId(), now });
      await tx.agentConversations.save(fresh);
      return ok(fresh);
    });
  }
}

/** Suppression définitive d'une conversation et de ses messages. */
export class DeleteAgentConversation {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(input: { agentId: Id; conversationId: Id }): Outcome<null> {
    return this.uow.run(async (tx) => {
      const agent = await chattingAgent(tx, input.agentId);
      if (!agent.ok) return agent;
      const found = ownedBy(
        await tx.agentConversations.getForUpdate(input.conversationId),
        input.agentId,
      );
      if (!found.ok) return found;
      await tx.agentConversations.delete(input.conversationId);
      return ok(null);
    });
  }
}

/** Ce que le navigateur transmet au bridge (`agent.chat`), construit par le serveur. */
export interface AgentChatContext {
  readonly conversationId: Id | null;
  readonly agent: AgentChatProfile;
  readonly office: { readonly name: string };
  readonly workingDirectory: string;
  readonly tasks: AgentChatTask[];
  /** Du plus ancien au plus récent ; le dernier message enregistré en fait partie. */
  readonly history: AgentChatTurn[];
  readonly summary: string;
  readonly model: string;
}

/**
 * Seules données qui partent vers l'agent : son profil et ses consignes (celles du bureau comprises,
 * comme pour une tâche), son bureau, SES tâches et SA conversation ouverte.
 */
export class GetAgentChatContext {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(input: { agentId: Id }): Outcome<AgentChatContext> {
    return this.uow.run(async (tx) => {
      const found = await chattingAgent(tx, input.agentId);
      if (!found.ok) return found;
      const agent = found.value;
      const office = agent.officeId === null ? null : await tx.offices.get(agent.officeId);
      if (!office || !hasProject(office)) {
        return conflict("office_without_project", "Le bureau de cet agent n'a pas de projet.");
      }
      const tasks = [...(await tx.tasks.list({ agentId: agent.id }))]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_AGENT_CHAT_TASKS)
        .map(({ title, status, result }) => ({
          title,
          status,
          ...(result ? { result: result.slice(0, MAX_AGENT_CHAT_TASK_RESULT_LENGTH) } : {}),
        }));
      const conversation = await tx.agentConversations.getActive(agent.id);
      const window = conversation
        ? buildContextWindow(
            conversation,
            await tx.agentConversations.listMessagesAfter(
              conversation.id,
              conversation.summarizedThrough,
            ),
          )
        : { summary: null, messages: [] };
      return ok({
        conversationId: conversation?.id ?? null,
        agent: {
          name: agent.name,
          role: agent.role,
          instructions: renderSessionPrompt(agent, office.guidelines).slice(
            0,
            MAX_AGENT_CHAT_INSTRUCTIONS_LENGTH,
          ),
        },
        office: { name: office.name },
        workingDirectory: office.workingDirectory,
        tasks,
        history: window.messages.map(({ author, content }) => ({ author, text: content })),
        summary: window.summary ?? "",
        model: agent.model,
      });
    });
  }
}
