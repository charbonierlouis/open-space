import { CeoChat } from "../application/ceo-chat";
import type { TaskView } from "../domain/task";
import { BridgeCeoChatLink } from "../infrastructure/bridge-ceo-chat-link";
import type { ChannelLike } from "../infrastructure/bridge-task-execution-link";
import { HttpConversationApi } from "../infrastructure/http-conversation-api";
import { HttpOrganisationApi } from "../infrastructure/http-organisation-api";
import { HttpRoutineApi } from "../infrastructure/http-routine-api";
import { BrowserScheduler } from "../infrastructure/system/browser-scheduler";
import { LocalExchangeMemory } from "../infrastructure/local-exchange-memory";
import { WebLocksExchangeLock } from "../infrastructure/web-locks-exchange-lock";
import { SystemClock } from "../infrastructure/system/system-clock";
import { CryptoIdGenerator } from "../infrastructure/system/crypto-id-generator";
import { browserFetch } from "./browser-fetch";

/**
 * Racine de composition de la discussion avec le CEO côté navigateur : la couche anti-corruption sur
 * le canal du bridge, les API locales par `fetch` (limitées à l'entreprise de l'utilisateur) et le
 * cas d'usage. Rien n'est écouté ni appelé avant `start()` / `open()`.
 */
export function composeCeoChat(
  channel: ChannelLike,
  deps: {
    onTaskCreated: (task: TaskView) => void;
    onAgentHired: () => void;
    /** Version du protocole négociée avec le bridge (`null` hors connexion), lue à chaque envoi. */
    negotiatedVersion?: () => number | null;
  },
): CeoChat {
  return new CeoChat({
    conversation: new HttpConversationApi(browserFetch),
    organisation: new HttpOrganisationApi(browserFetch),
    routines: new HttpRoutineApi(browserFetch),
    link: new BridgeCeoChatLink(channel, deps.negotiatedVersion),
    // Un seul onglet reprend un message resté sans réponse (Web Locks API quand elle existe).
    lock: new WebLocksExchangeLock(typeof navigator === "undefined" ? undefined : navigator.locks),
    // Messages abandonnés ou en échec : jamais renvoyés tout seuls, même dans un autre onglet.
    memory: new LocalExchangeMemory(),
    scheduler: new BrowserScheduler(),
    ids: new CryptoIdGenerator(),
    clock: new SystemClock(),
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    onTaskCreated: deps.onTaskCreated,
    onAgentHired: deps.onAgentHired,
  });
}
