import { compactConversation } from "../domain/conversation-context";
import {
  appendMessage,
  type Conversation,
  type ConversationMessage,
  type MessageInput,
} from "../domain/conversation";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationTransaction } from "./ports";

/**
 * Brique interne (pas un cas d'usage exposé) : ajoute un message à une conversation verrouillée par
 * l'appelant, dans sa transaction. Les messages qui sortent de la fenêtre de contexte passent dans le
 * résumé tout de suite : la lecture du contexte ne coûte rien (voir `conversation-context.ts`).
 */
export async function recordConversationMessage(
  tx: OrganisationTransaction,
  ids: IdGenerator,
  clock: Clock,
  conversation: Conversation,
  input: MessageInput,
): Promise<
  Result<{ conversation: Conversation; message: ConversationMessage }, OrganisationError>
> {
  const now = clock.now();
  const appended = appendMessage(conversation, { id: ids.newId(), now }, input);
  if (!appended.ok) return appended;
  await tx.conversations.save(appended.value.conversation);
  await tx.conversationMessages.save(appended.value.message);
  const unsummarized = await tx.conversationMessages.listAfter(
    conversation.id,
    conversation.summarizedThrough,
  );
  const compacted = compactConversation(appended.value.conversation, unsummarized, now);
  if (compacted !== appended.value.conversation) await tx.conversations.save(compacted);
  return ok({ conversation: compacted, message: appended.value.message });
}
