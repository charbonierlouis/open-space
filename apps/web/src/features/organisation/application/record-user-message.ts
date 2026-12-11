import {
  startConversation,
  type Conversation,
  type ConversationMessage,
} from "../domain/conversation";
import type { OrganisationError } from "../domain/errors";
import type { Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordConversationMessage } from "./record-conversation-message";

/**
 * Cas d'usage : l'utilisateur écrit au CEO. Le message est enregistré tout de suite (même si
 * l'ordinateur n'est pas relié : il partira à la reconnexion) ; la conversation s'ouvre au premier
 * message. Le verrou d'ouverture évite deux conversations ouvertes par deux premiers messages
 * simultanés.
 */
export class RecordUserMessage {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: {
    readonly content: string;
  }): Promise<
    Result<{ conversation: Conversation; message: ConversationMessage }, OrganisationError>
  > {
    return this.uow.run(async (tx) => {
      await tx.conversations.lockActivation();
      const conversation =
        (await tx.conversations.getActiveForUpdate()) ??
        startConversation({ id: this.ids.newId(), now: this.clock.now() });
      return recordConversationMessage(tx, this.ids, this.clock, conversation, {
        author: "user",
        content: input.content,
      });
    });
  }
}
