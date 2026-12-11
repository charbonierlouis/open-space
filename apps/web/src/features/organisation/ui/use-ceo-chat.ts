"use client";

import { useSyncExternalStore } from "react";
import type { CeoChat, CeoChatState } from "../application/ceo-chat";

const NONE: CeoChatState = {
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

/** L'état de la discussion avec le CEO, observé depuis React (se met à jour à chaque changement). */
export function useCeoChatState(chat: CeoChat): CeoChatState {
  return useSyncExternalStore(
    (listener) => chat.subscribe(listener),
    () => chat.getState(),
    () => NONE,
  );
}
