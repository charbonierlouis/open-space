"use client";

import { useLayoutEffect, useRef } from "react";
import type { Id } from "@open-space/shared/domain";
import type { CeoChatState } from "../application/ceo-chat";
import type { ProposalCorrections } from "../application/conversation-api";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { ClaudeLoginCta, useResendGate } from "./claude-login-invitation";
import { CeoChatProposalCard, type ChatTeamMember } from "./ceo-chat-proposal-card";
import {
  exchangeView,
  formatMessageTime,
  groupMessages,
  bubbleText,
  lapsedProposalNote,
  needsResend,
  proposalCardView,
  screenOf,
  type ProposalDirectory,
} from "./ceo-chat-view";

const SECONDARY = `min-h-11 rounded-xl bg-white px-3 py-2 text-sm font-bold text-[#1C1B22] ring-1 ring-[#CFCBC0] hover:bg-zinc-100 ${FOCUS_RING}`;
const SUGGESTIONS = ["Où en est l'équipe ?", "Qui est libre ?", "Qu'y a-t-il à valider ?"];
/** Distance au bas (px) en dessous de laquelle le fil suit les nouveaux messages. */
const STICKY_PX = 80;

export interface ThreadActions {
  retry: () => void;
  reload: () => void;
  loadOlder: () => void;
  accept: (messageId: Id, corrections?: ProposalCorrections) => void;
  decline: (messageId: Id) => void;
}

/**
 * Échec faute de connexion à Claude (#216) : « Se connecter à Claude », puis « Renvoyer le message »,
 * désactivé tant que Claude n'est pas connecté.
 */
export function ClaudeLoginFailure({
  title,
  detail,
  retryLabel,
  onRetry,
}: {
  title: string;
  detail: string;
  retryLabel: string | null;
  onRetry: () => void;
}) {
  const gate = useResendGate();
  return (
    <div
      role="alert"
      className="flex max-w-[88%] flex-col items-start gap-2.5 rounded-[14px] bg-[#FEF3C7] px-4 py-3.5"
    >
      <p className="text-sm font-bold text-[#78350F]">{title}</p>
      <p className="text-sm leading-relaxed text-[#78350F]">{detail}</p>
      <div className="flex flex-wrap gap-2">
        <ClaudeLoginCta />
        {retryLabel && (
          <button
            type="button"
            onClick={onRetry}
            disabled={gate.disabled}
            className={`min-h-11 rounded-xl border border-[#E5C07B] bg-transparent px-4 text-sm font-bold text-[#8A5A00] enabled:hover:bg-[#FDE9B0] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
          >
            {retryLabel}
          </button>
        )}
      </div>
      {gate.hint && <p className="text-xs text-[#78350F]">{gate.hint}</p>}
    </div>
  );
}

/** Texte du modèle ou de l'utilisateur : toujours du texte brut, avec ses retours à la ligne. */
const BUBBLE = "max-w-[85%] rounded-2xl px-3 py-2 text-sm break-words whitespace-pre-wrap";

/**
 * Corps de la fenêtre : l'état (chargement, erreur, vide) ou le fil `role="log"` (annoncé poliment :
 * chaque message ajouté est lu). La réponse en cours est marquée `aria-busy` : elle n'est lue qu'une
 * fois terminée, ajoutée comme message, pas à chaque morceau.
 */
export function CeoChatThread({
  state,
  actions,
  directory,
  team,
  now,
  timeZone,
  onPick,
  onOpenTask,
}: {
  state: CeoChatState;
  actions: ThreadActions;
  directory: ProposalDirectory;
  team: readonly ChatTeamMember[];
  now: number;
  timeZone: string;
  onPick: (text: string) => void;
  onOpenTask: (taskId: Id) => void;
}) {
  const screen = screenOf(state);
  const scroller = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const before = useRef<{ firstId: string | null; height: number }>({ firstId: null, height: 0 });
  const exchange = exchangeView(state.exchange);
  const first = state.messages[0]?.id ?? null;
  const writingText = state.exchange?.phase === "writing" ? state.exchange.text : "";

  // Le fil suit les nouveaux messages tant qu'on est en bas ; des messages plus anciens chargés en haut
  // ne le font pas sauter.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const prepended = before.current.firstId !== null && before.current.firstId !== first;
    if (prepended) element.scrollTop += element.scrollHeight - before.current.height;
    else if (stuck.current) element.scrollTop = element.scrollHeight;
    before.current = { firstId: first, height: element.scrollHeight };
  }, [screen, first, state.messages.length, state.exchange, writingText]);

  if (screen === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <p role="status" className="text-sm font-bold text-[#3F3D4A]">
          Chargement de la discussion…
        </p>
      </div>
    );
  }
  if (screen === "error") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p role="alert" className="text-sm font-bold text-[#7F1D1D]">
          {state.loadError}
        </p>
        <button type="button" onClick={actions.reload} className={SECONDARY}>
          Réessayer
        </button>
      </div>
    );
  }
  if (screen === "empty") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-6 text-center">
        <p className="text-base font-bold text-[#1C1B22]">Posez une question au CEO</p>
        <p className="text-sm text-[#3F3D4A]">
          Il connaît l&apos;état de l&apos;équipe et peut vous proposer des tâches à lancer.
        </p>
        <ul className="flex flex-wrap justify-center gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <li key={suggestion}>
              <button type="button" onClick={() => onPick(suggestion)} className={SECONDARY}>
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const groups = groupMessages(state.messages);
  return (
    <div
      ref={scroller}
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      aria-label="Messages de la discussion"
      tabIndex={0}
      onScroll={(event) => {
        const el = event.currentTarget;
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_PX;
      }}
      className={`flex flex-1 flex-col gap-3 overflow-y-auto p-3 ${FOCUS_RING}`}
    >
      {state.hasMore && (
        <button
          type="button"
          onClick={actions.loadOlder}
          disabled={state.loadingOlder}
          className={`${SECONDARY} self-center`}
        >
          {state.loadingOlder ? "Chargement…" : "Voir les messages précédents"}
        </button>
      )}
      {groups.map((group) => {
        const mine = group.author === "user";
        return (
          <section
            key={group.key}
            aria-label={`${group.authorLabel}, ${formatMessageTime(group.startedAt, now, timeZone)}`}
            className={`flex flex-col gap-1 ${mine ? "items-end" : "items-start"}`}
          >
            <p className="px-1 text-xs text-[#3F3D4A]">
              <span className="font-bold">{group.authorLabel}</span>
              {" · "}
              <time dateTime={new Date(group.startedAt).toISOString()}>
                {formatMessageTime(group.startedAt, now, timeZone)}
              </time>
            </p>
            {group.messages.map((message) => {
              const card = proposalCardView(message, state.proposals[message.id], directory, now);
              const text = bubbleText(message);
              const lapsed = lapsedProposalNote(state, message.id);
              return (
                <div
                  key={message.id}
                  className={`flex w-full flex-col ${mine ? "items-end" : "items-start"}`}
                >
                  {text !== null && (
                    <p
                      className={`${BUBBLE} ${mine ? "bg-[#4F46E5] text-white" : "bg-[#EFEDE6] text-[#1C1B22]"}`}
                    >
                      {text}
                    </p>
                  )}
                  {lapsed && (
                    <p role="note" className="px-1 text-xs font-bold text-[#7A4B00]">
                      {lapsed}
                    </p>
                  )}
                  {card && (
                    <div className="w-full max-w-[95%]">
                      <CeoChatProposalCard
                        message={message}
                        card={card}
                        team={team}
                        onAccept={actions.accept}
                        onDecline={actions.decline}
                        onOpenTask={onOpenTask}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}

      {exchange?.kind === "typing" && (
        <p role="status" className="flex items-center gap-2 px-1 text-sm font-bold text-[#3F3D4A]">
          {/* Seul le point décoratif clignote : le texte garde son contraste en permanence. */}
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full bg-[#4F46E5] motion-safe:animate-pulse"
          />
          {exchange.label}
        </p>
      )}
      {exchange?.kind === "streaming" && (
        <div className="flex flex-col items-start gap-1" aria-busy="true">
          <p className="px-1 text-xs font-bold text-[#3F3D4A]">{exchange.label}</p>
          <p className={`${BUBBLE} bg-[#EFEDE6] text-[#1C1B22]`}>{exchange.text}</p>
        </div>
      )}
      {exchange?.kind === "queued" && (
        <p className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm font-bold text-[#78350F]">
          {exchange.label}
        </p>
      )}
      {exchange?.kind === "failed" && exchange.needsClaudeLogin && (
        <ClaudeLoginFailure
          title={exchange.message}
          detail={exchange.detail ?? ""}
          retryLabel={exchange.retryLabel}
          onRetry={actions.retry}
        />
      )}
      {exchange?.kind === "failed" && !exchange.needsClaudeLogin && (
        <div className="flex flex-col items-start gap-2 rounded-xl bg-[#FEE2E2] px-3 py-2">
          <p className="text-sm font-bold text-[#7F1D1D]">{exchange.message}</p>
          {exchange.retryLabel && (
            <button type="button" onClick={actions.retry} className={SECONDARY}>
              {exchange.retryLabel}
            </button>
          )}
        </div>
      )}
      {needsResend(state) && (
        <div className="flex flex-col items-start gap-2 rounded-xl bg-[#FEF3C7] px-3 py-2">
          <p className="text-sm font-bold text-[#78350F]">
            Le CEO n&apos;a pas répondu à votre dernier message.
          </p>
          <button type="button" onClick={actions.retry} className={SECONDARY}>
            Renvoyer
          </button>
        </div>
      )}
    </div>
  );
}
