import { AgentChats } from "../application/agent-chat";
import { BridgeAgentChatLink } from "../infrastructure/bridge-agent-chat-link";
import type { ChannelLike } from "../infrastructure/bridge-task-execution-link";
import { HttpAgentConversationApi } from "../infrastructure/http-agent-conversation-api";
import { BrowserScheduler } from "../infrastructure/system/browser-scheduler";
import { CryptoIdGenerator } from "../infrastructure/system/crypto-id-generator";
import { browserFetch } from "./browser-fetch";

/** Racine de composition des discussions avec les agents côté navigateur. */
export function composeAgentChats(channel: ChannelLike): AgentChats {
  return new AgentChats({
    api: new HttpAgentConversationApi(browserFetch),
    link: new BridgeAgentChatLink(channel),
    ids: new CryptoIdGenerator(),
    scheduler: new BrowserScheduler(),
  });
}
