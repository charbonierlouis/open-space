"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ceoChatAvailability } from "@/features/bridge-connection/domain/command-policy";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import type { CeoChat, CeoChatState } from "@/features/organisation/application/ceo-chat";
import { composeCeoChat } from "@/features/organisation/ui/compose-ceo-chat";
import type { CeoChatActions } from "@/features/organisation/ui/ceo-chat-window";
import { useOrganisationSession } from "@/features/organisation/ui/organisation-provider";
import { useCeoChatState } from "@/features/organisation/ui/use-ceo-chat";
import { useLatest, useLiveWork } from "./live-work-provider";

/** Le badge de non-lus est relu à cette cadence tant que la fenêtre est fermée. */
const UNREAD_REFRESH_MS = 60_000;

/**
 * La discussion avec le CEO : son état et ses actions, pour le bouton « Messages » de la barre (badge)
 * et la fenêtre. `open` / `close` suivent la fenêtre : ouverte, les réponses sont lues au fur et à
 * mesure ; fermée, elles s'ajoutent au badge.
 */
export interface CeoChatSession {
  readonly state: CeoChatState;
  readonly actions: CeoChatActions;
  open: () => void;
  close: () => void;
  /** Fenêtre réduite : les réponses qui arrivent ne sont pas lues. */
  setMinimized: (minimized: boolean) => void;
}

/**
 * Relais vers la réaction du moment (relire l'entreprise, répartir) : le cas d'usage est composé une fois,
 * la réaction change avec les fournisseurs (`requestDispatch`) sans le recomposer, ce qui perdrait la
 * discussion en cours.
 */
class ReactionRelay {
  private handler: () => void = () => {};
  set(handler: () => void): void {
    this.handler = handler;
  }
  readonly run = (): void => this.handler();
}

const CeoChatContext = createContext<CeoChatSession | null>(null);

/**
 * Seul endroit qui relie le canal du bridge (`bridge-connection`) à la discussion (`organisation`) :
 * la disponibilité du CEO suit la liaison et la version négociée du protocole (v17). Doit être placé
 * sous `LiveWorkProvider`, `OrganisationProvider` et `BridgeConnectionProvider`.
 */
export function CeoChatProvider({ children }: { children: ReactNode }) {
  const { channel, state: bridge } = useSharedBridgeConnection();
  const session = useOrganisationSession();
  const { requestDispatch } = useLiveWork();
  const [created] = useState(() => new ReactionRelay());
  const [hired] = useState(() => new ReactionRelay());
  // La tâche vient d'être créée par le serveur : relire les tâches, puis répartir sans attendre.
  useEffect(
    () =>
      created.set(() => {
        void session.refresh();
        requestDispatch();
      }),
    [created, session, requestDispatch],
  );

  // Un agent vient d'être recruté depuis une carte : il apparaît dans son bureau sans recharger.
  useEffect(() => hired.set(() => void session.refresh()), [hired, session]);

  // Lue à chaque envoi : la trace d'une routine ne part qu'à un bridge v30 ou plus, les profils
  // recrutables et les places des bureaux qu'à un bridge v31 ou plus.
  const negotiatedVersion = useLatest(
    bridge.status === "connected" ? bridge.negotiatedProtocolVersion : null,
  );
  const chat = useMemo<CeoChat>(
    () =>
      composeCeoChat(channel, {
        onTaskCreated: created.run,
        onAgentHired: hired.run,
        negotiatedVersion,
      }),
    [channel, created, hired, negotiatedVersion],
  );
  const state = useCeoChatState(chat);

  useEffect(() => chat.start(), [chat]);

  const availability = ceoChatAvailability({
    status: bridge.status,
    negotiatedProtocolVersion:
      bridge.status === "connected" ? bridge.negotiatedProtocolVersion : null,
  });
  useEffect(() => chat.setAvailability(availability), [chat, availability]);

  // Badge : relu au chargement, à intervalle régulier et au retour sur l'onglet.
  useEffect(() => {
    void chat.refreshUnread();
    const timer = setInterval(() => void chat.refreshUnread(), UNREAD_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void chat.refreshUnread();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [chat]);

  const value = useMemo<CeoChatSession>(
    () => ({
      state,
      open: () => void chat.open(),
      close: () => chat.close(),
      setMinimized: (minimized) => chat.setMinimized(minimized),
      actions: {
        send: (text) => chat.send(text),
        retry: () => void chat.retry(),
        cancel: () => chat.cancel(),
        loadOlder: () => void chat.loadOlder(),
        reload: () => void chat.open(),
        startNew: () => void chat.startNewConversation(),
        accept: (messageId, corrections) => void chat.accept(messageId, corrections),
        decline: (messageId) => void chat.decline(messageId),
      },
    }),
    [chat, state],
  );

  return <CeoChatContext value={value}>{children}</CeoChatContext>;
}

export function useCeoChat(): CeoChatSession {
  const value = useContext(CeoChatContext);
  if (!value) throw new Error("useCeoChat doit être utilisé sous <CeoChatProvider>.");
  return value;
}
