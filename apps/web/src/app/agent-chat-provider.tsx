"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Id } from "@open-space/shared/domain";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { IDLE_AGENT_CHAT, type AgentChats } from "@/features/organisation/application/agent-chat";
import type { AgentChatActions } from "@/features/organisation/ui/agent-chat-panel";
import { composeAgentChats } from "@/features/organisation/ui/compose-agent-chats";

/**
 * Les discussions avec les agents (#404). Elles vivent au-dessus des fenêtres : fermer la discussion
 * n'interrompt pas la réponse en cours.
 */
const AgentChatContext = createContext<AgentChats | null>(null);

export function AgentChatProvider({ children }: { children: ReactNode }) {
  const { channel } = useSharedBridgeConnection();
  const chats = useMemo(() => composeAgentChats(channel), [channel]);
  useEffect(() => chats.start(), [chats]);
  return <AgentChatContext value={chats}>{children}</AgentChatContext>;
}

function useAgentChats(): AgentChats {
  const chats = useContext(AgentChatContext);
  if (!chats) throw new Error("useAgentChat doit être utilisé sous <AgentChatProvider>.");
  return chats;
}

/** La discussion avec un agent : son état et ses actions. */
export function useAgentChat(agentId: Id) {
  const session = useAgentChats().for(agentId);
  const state = useSyncExternalStore(
    (listener) => session.subscribe(listener),
    () => session.getState(),
    () => IDLE_AGENT_CHAT,
  );
  const actions = useMemo<AgentChatActions>(
    () => ({
      send: (text) => session.send(text),
      retry: () => void session.retry(),
      cancel: () => session.cancel(),
      reload: () => void session.open(),
      loadOlder: () => void session.loadOlder(),
      startNew: () => void session.startNew(),
      showHistory: () => void session.showHistory(),
      view: (id) => void session.view(id),
      remove: (id) => void session.remove(id),
    }),
    [session],
  );
  return { state, actions };
}

const NOBODY: readonly Id[] = [];

/** Les agents qui rédigent une réponse, pour la scène (#406). */
export function useReplyingAgentIds(): readonly Id[] {
  const chats = useAgentChats();
  return useSyncExternalStore(
    (listener) => chats.subscribe(listener),
    () => chats.writingAgentIds(),
    () => NOBODY,
  );
}
