"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Id } from "@open-space/shared/domain";
import type { CeoChatState } from "../application/ceo-chat";
import type { ProposalCorrections } from "../application/conversation-api";
import { CloseIcon, FitIcon, MinusIcon } from "@/shared/ui/icons";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { CeoChatComposer } from "./ceo-chat-composer";
import type { ChatTeamMember } from "./ceo-chat-proposal-card";
import { CeoChatThread } from "./ceo-chat-thread";
import { availabilityBanner, type ProposalDirectory } from "./ceo-chat-view";

/** Ce que la fenêtre peut demander au cas d'usage ; `send` dit si le message est enregistré. */
export interface CeoChatActions {
  send: (text: string) => Promise<boolean>;
  retry: () => void;
  cancel: () => void;
  loadOlder: () => void;
  reload: () => void;
  startNew: () => void;
  accept: (messageId: Id, corrections?: ProposalCorrections) => void;
  decline: (messageId: Id) => void;
}

/** Bureaux et agents de l'entreprise : noms des cartes et choix de « Modifier ». */
export interface ChatDirectory extends ProposalDirectory {
  readonly team: readonly ChatTeamMember[];
}

/** Identifiant de la fenêtre dans la page : cible de `aria-controls` du bouton « Messages ». */
export const CEO_CHAT_WINDOW_ID = "ceo-chat-window";

const BANNER_TONE = {
  ok: "bg-[#DCFCE7] text-[#14532D]",
  waiting: "bg-[#FEF3C7] text-[#78350F]",
  blocked: "bg-[#FEE2E2] text-[#7F1D1D]",
} as const;
const DOT_TONE = { ok: "bg-[#16A34A]", waiting: "bg-[#D97706]", blocked: "bg-[#DC2626]" } as const;

const HEADER_BUTTON = `flex size-11 items-center justify-center rounded-xl text-[#1C1B22] hover:bg-zinc-100 ${FOCUS_RING}`;

/**
 * Fenêtre de discussion avec le CEO (#126), ancrée en bas à droite au-dessus de la barre, réductible,
 * en plein écran sur mobile. Non modale : la scène reste utilisable derrière. À l'ouverture le focus
 * va dans le champ de saisie ; à la fermeture (bouton, Échap) il retourne à l'élément qui l'avait
 * ouverte. Composant de présentation : l'état et les actions viennent du cas d'usage.
 */
export function CeoChatWindow({
  state,
  actions,
  directory,
  now,
  timeZone,
  minimized,
  onToggleMinimized,
  onClose,
  onOpenTask,
  returnFocus,
  rightOffset,
}: {
  state: CeoChatState;
  actions: CeoChatActions;
  directory: ChatDirectory;
  now: number;
  timeZone: string;
  minimized: boolean;
  onToggleMinimized: () => void;
  onClose: () => void;
  onOpenTask: (taskId: Id) => void;
  /** Où rendre le focus à la fermeture ; sinon l'élément qui l'avait à l'ouverture. */
  returnFocus?: () => HTMLElement | null;
  /** Décalage (px) depuis le bord droit quand un tiroir latéral est ouvert. */
  rightOffset?: number;
}) {
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [opener] = useState(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null),
  );
  const banner = availabilityBanner(state.availability);
  const idle = state.messages.length === 0 && state.exchange === null;

  // Focus : dans le champ à l'ouverture (sur le bouton d'agrandissement si réduite), rendu à la fermeture.
  const returnRef = useRef(returnFocus);
  useEffect(() => {
    returnRef.current = returnFocus;
  });
  useEffect(() => {
    (input.current ?? toggle.current)?.focus();
    return () => {
      const target = returnRef.current?.() ?? opener;
      if (target?.isConnected) target.focus();
    };
  }, [opener]);

  // Agrandie de nouveau, le focus retrouve le champ de saisie.
  const wasMinimized = useRef(minimized);
  useEffect(() => {
    if (wasMinimized.current && !minimized) input.current?.focus();
    wasMinimized.current = minimized;
  }, [minimized]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.stopPropagation();
    onClose();
  };

  return (
    <section
      id={CEO_CHAT_WINDOW_ID}
      role="dialog"
      aria-label="Discussion avec le CEO"
      onKeyDown={onKeyDown}
      style={rightOffset === undefined ? undefined : { right: rightOffset }}
      className={`fixed right-6 bottom-36 z-40 flex w-[24rem] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-2xl bg-white text-[#1C1B22] shadow-[0_12px_40px_rgba(28,27,34,0.3)] ring-1 ring-[#E6E3DC] max-sm:inset-0 max-sm:h-auto max-sm:w-auto max-sm:max-w-none max-sm:rounded-none ${
        minimized ? "" : "h-[min(36rem,calc(100dvh-11rem))]"
      }`}
    >
      <header className="flex items-center gap-2 border-b border-[#E6E3DC] p-2 pl-4">
        <span
          aria-hidden="true"
          className={`size-2.5 shrink-0 rounded-full ${DOT_TONE[banner.tone]}`}
        />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-bold">Le CEO</h2>
          <p className="truncate text-xs text-[#3F3D4A]">{banner.title}</p>
        </div>
        <button
          ref={toggle}
          type="button"
          aria-expanded={!minimized}
          aria-label={minimized ? "Agrandir la discussion" : "Réduire la discussion"}
          onClick={onToggleMinimized}
          className={`${HEADER_BUTTON} max-sm:hidden`}
        >
          {minimized ? <FitIcon className="size-5" /> : <MinusIcon className="size-5" />}
        </button>
        <button
          type="button"
          aria-label="Fermer la discussion"
          onClick={onClose}
          className={HEADER_BUTTON}
        >
          <CloseIcon className="size-5" />
        </button>
      </header>

      {!minimized && (
        <>
          {banner.detail && (
            <p className={`px-4 py-2 text-sm font-bold ${BANNER_TONE[banner.tone]}`}>
              {banner.detail}
            </p>
          )}
          <CeoChatThread
            state={state}
            actions={actions}
            directory={directory}
            team={directory.team}
            now={now}
            timeZone={timeZone}
            onPick={(suggestion) => {
              setText(suggestion);
              input.current?.focus();
            }}
            onOpenTask={onOpenTask}
          />
          <div className="flex justify-end border-t border-[#E6E3DC] px-3 pt-2">
            <button
              type="button"
              onClick={actions.startNew}
              disabled={idle}
              className={`min-h-11 rounded-xl px-3 text-sm font-bold text-[#3F3D4A] underline hover:bg-zinc-100 disabled:no-underline disabled:opacity-60 ${FOCUS_RING}`}
            >
              Nouvelle conversation
            </button>
          </div>
          <CeoChatComposer
            text={text}
            onTextChange={setText}
            availability={state.availability}
            exchange={state.exchange}
            sendError={state.sendError}
            onSend={actions.send}
            onCancel={actions.cancel}
            inputRef={input}
          />
        </>
      )}
    </section>
  );
}
