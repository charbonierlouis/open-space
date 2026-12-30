import type { Id } from "@open-space/shared/domain";

/** Deux messages du même auteur à plus de 5 minutes d'écart ne sont plus dans le même groupe. */
export const GROUP_GAP_MS = 5 * 60_000;

interface GroupableMessage<Author extends string> {
  readonly id: Id;
  readonly author: Author;
  readonly createdAt: number;
}

export interface ChatMessageGroup<Message extends GroupableMessage<string>> {
  readonly key: Id;
  readonly author: Message["author"];
  readonly authorLabel: string;
  readonly startedAt: number;
  readonly messages: readonly Message[];
}

/** Regroupe les messages consécutifs du même auteur, proches dans le temps. */
export function groupByAuthor<Author extends string, Message extends GroupableMessage<Author>>(
  messages: readonly Message[],
  labels: Record<Author, string>,
): ChatMessageGroup<Message>[] {
  const groups: { first: Message; items: Message[]; last: number }[] = [];
  for (const message of messages) {
    const current = groups.at(-1);
    if (
      current &&
      current.first.author === message.author &&
      message.createdAt - current.last <= GROUP_GAP_MS
    ) {
      current.items.push(message);
      current.last = message.createdAt;
    } else {
      groups.push({ first: message, items: [message], last: message.createdAt });
    }
  }
  return groups.map(({ first, items }) => ({
    key: first.id,
    author: first.author,
    authorLabel: labels[first.author],
    startedAt: first.createdAt,
    messages: items,
  }));
}
