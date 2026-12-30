"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Id } from "@open-space/shared/domain";
import { BUTTON } from "@/shared/ui/button";
import { CloseIcon } from "@/shared/ui/icons";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { AgentChatState } from "../application/agent-chat";
import type { AgentChatAccess, AgentChatMessage } from "../domain/agent-chat";
import {
  agentChatScreen,
  agentComposerView,
  agentExchangeView,
  conversationLabel,
  needsAgentResend,
} from "./agent-chat-view";
import { ChatComposer } from "./chat-composer";
import { groupByAuthor } from "./chat-grouping";
import { BUBBLE, ChatGroup, ChatLog, ChatStreaming, ChatTyping } from "./chat-thread-parts";

export interface AgentChatActions {
  send: (text: string) => Promise<boolean>;
  retry: () => void;
  cancel: () => void;
  reload: () => void;
  loadOlder: () => void;
  startNew: () => void;
  showHistory: () => void;
  view: (conversationId: Id) => void;
  remove: (conversationId: Id) => void;
}

const SUGGESTIONS = [
  "Où est gérée l'authentification ?",
  "Qu'as-tu fait hier ?",
  "Comment ferais-tu ce changement ?",
];
const HINT =
  "Lecture seule : aucun fichier n'est modifié. Un secret écrit en dur dans un fichier de code ordinaire reste lisible.";
const HEADER_BUTTON = `flex size-11 shrink-0 items-center justify-center rounded-xl text-ink hover:bg-surface2 ${FOCUS_RING}`;

/**
 * Discussion avec un agent (#404), affichée dans son panneau. Composant de présentation : l'état et les
 * actions viennent du cas d'usage. Le focus va dans le champ à l'ouverture ; Échap ferme la
 * discussion sans fermer la fenêtre qui la contient.
 */
export function AgentChatPanel({
  agent,
  officeName,
  state,
  actions,
  access,
  busyNotice,
  now,
  timeZone,
  onClose,
  onMakeTask,
  makingTask = false,
  notice = null,
}: {
  agent: { name: string; role: string };
  officeName: string;
  state: AgentChatState;
  actions: AgentChatActions;
  access: AgentChatAccess;
  busyNotice: string | null;
  now: number;
  timeZone: string;
  onClose: () => void;
  /** « En faire une tâche » (#405) ; absent : rien à transformer. */
  onMakeTask?: () => void;
  /** Le formulaire de tâche est ouvert ; à sa fermeture, le focus revient au bouton. */
  makingTask?: boolean;
  /** Confirmation de la tâche créée. */
  notice?: string | null;
}) {
  const [text, setText] = useState("");
  /** Conversation dont la suppression attend confirmation. */
  const [deleting, setDeleting] = useState<Id | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const makeTask = useRef<HTMLButtonElement>(null);
  const wasMakingTask = useRef(false);
  const screen = agentChatScreen(state);
  const writing = state.exchange !== null && state.exchange.phase !== "failed";
  const readOnly = state.viewing !== null || screen === "history";

  useEffect(() => {
    if (input.current && !input.current.disabled) input.current.focus();
    else close.current?.focus();
  }, []);

  useEffect(() => {
    // Le bouton peut avoir disparu entre-temps : « Fermer », lui, est toujours là.
    if (wasMakingTask.current && !makingTask) (makeTask.current ?? close.current)?.focus();
    wasMakingTask.current = makingTask;
  }, [makingTask]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  const remove = (conversationId: Id) =>
    deleting === conversationId ? (
      <div role="group" aria-label="Confirmer la suppression" className="grid gap-2">
        <p role="alert" className="text-sm font-bold text-danger">
          Supprimer définitivement cette conversation ?
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setDeleting(null);
              actions.remove(conversationId);
              close.current?.focus();
            }}
            className={BUTTON.secondary}
          >
            Oui, supprimer
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => setDeleting(null)}
            className={BUTTON.secondary}
          >
            Annuler
          </button>
        </div>
      </div>
    ) : null;

  return (
    <section
      aria-label={`Discussion avec ${agent.name}`}
      onKeyDown={onKeyDown}
      className="flex h-[min(34rem,70dvh)] flex-col text-ink"
    >
      <header className="flex items-center gap-2 border-b border-line px-6 pb-2 max-sm:px-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold">{agent.name}</h2>
          <p className="truncate text-sm text-muted">
            {agent.role} · {officeName}
          </p>
        </div>
        <button
          ref={close}
          type="button"
          aria-label="Fermer la discussion"
          onClick={onClose}
          className={HEADER_BUTTON}
        >
          <CloseIcon className="size-5" />
        </button>
      </header>

      {busyNotice && (
        <p className="bg-warning/10 px-4 py-2 text-sm font-bold text-warning">{busyNotice}</p>
      )}
      {access.kind !== "available" && (
        <p role="status" className="bg-danger/10 px-4 py-2 text-sm font-bold text-danger">
          {access.reason}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-x-2 px-3 pt-2">
        {screen === "history" || state.viewing !== null ? (
          <button type="button" onClick={actions.reload} className={BUTTON.discrete}>
            Revenir à la conversation en cours
          </button>
        ) : (
          <>
            {onMakeTask && screen === "conversation" && !writing && (
              <button ref={makeTask} type="button" onClick={onMakeTask} className={BUTTON.discrete}>
                En faire une tâche
              </button>
            )}
            <button type="button" onClick={actions.showHistory} className={BUTTON.discrete}>
              Historique
            </button>
            <button
              type="button"
              onClick={actions.startNew}
              disabled={state.messages.length === 0}
              className={BUTTON.discrete}
            >
              Nouvelle conversation
            </button>
          </>
        )}
      </div>

      <p role="status" className="px-4 text-sm font-bold text-success">
        {notice}
      </p>

      {/* Sans champ de saisie, l'erreur d'une action (ouvrir, supprimer) s'affiche ici. */}
      {readOnly && state.error && (
        <p
          role="alert"
          className="mx-4 rounded-lg bg-danger/10 px-3 py-2 text-sm font-bold text-danger"
        >
          {state.error}
        </p>
      )}

      {screen === "loading" && (
        <p role="status" className="flex-1 p-6 text-center text-sm font-bold">
          Chargement de la discussion…
        </p>
      )}
      {screen === "error" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p role="alert" className="text-sm font-bold text-danger">
            {state.error}
          </p>
          <button type="button" onClick={actions.reload} className={BUTTON.secondary}>
            Réessayer
          </button>
        </div>
      )}
      {screen === "empty" && (
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
          <p className="text-base font-bold">Posez une question à {agent.name}</p>
          <p className="text-sm">
            {agent.name} connaît son métier, ses tâches et le projet de son bureau, et ne modifie
            rien.
          </p>
          <ul className="grid gap-2">
            {SUGGESTIONS.map((suggestion) => (
              <li key={suggestion}>
                <button
                  type="button"
                  onClick={() => {
                    setText(suggestion);
                    input.current?.focus();
                  }}
                  disabled={access.kind !== "available"}
                  className={`${BUTTON.secondary} w-full`}
                >
                  {suggestion}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {screen === "history" && (
        <ul aria-label="Conversations" className="flex flex-1 flex-col gap-2 overflow-y-auto p-4">
          {state.history?.length === 0 && <li className="text-sm">Aucune conversation.</li>}
          {state.history?.map((conversation) => (
            <li key={conversation.id} className="grid gap-2 rounded-xl bg-surface2 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => actions.view(conversation.id)}
                  className={BUTTON.discrete}
                >
                  {conversationLabel(conversation, timeZone)}
                </button>
                <button
                  type="button"
                  aria-label={`Supprimer : ${conversationLabel(conversation, timeZone)}`}
                  onClick={() => setDeleting(conversation.id)}
                  className={BUTTON.discrete}
                >
                  Supprimer
                </button>
              </div>
              {remove(conversation.id)}
            </li>
          ))}
        </ul>
      )}
      {screen === "conversation" && (
        <Messages
          name={agent.name}
          state={state}
          actions={actions}
          canRetry={access.kind === "available"}
          now={now}
          timeZone={timeZone}
        />
      )}
      {state.viewing !== null && (
        <div className="grid gap-2 border-t border-line p-3">
          {deleting === state.viewing ? (
            remove(state.viewing)
          ) : (
            <button
              type="button"
              onClick={() => setDeleting(state.viewing)}
              className={BUTTON.secondary}
            >
              Supprimer cette conversation
            </button>
          )}
        </div>
      )}
      {!readOnly && (
        <ChatComposer
          text={text}
          onTextChange={setText}
          label={`Votre message à ${agent.name}`}
          view={agentComposerView({ text, name: agent.name, access, writing })}
          busy={writing}
          error={screen === "error" ? null : state.error}
          hint={HINT}
          onSend={actions.send}
          onCancel={actions.cancel}
          inputRef={input}
        />
      )}
    </section>
  );
}

function Messages({
  name,
  state,
  actions,
  canRetry,
  now,
  timeZone,
}: {
  name: string;
  state: AgentChatState;
  actions: AgentChatActions;
  canRetry: boolean;
  now: number;
  timeZone: string;
}) {
  const exchange = state.viewing === null ? agentExchangeView(state.exchange, name) : null;
  const groups = groupByAuthor<AgentChatMessage["author"], AgentChatMessage>(state.messages, {
    user: "Vous",
    agent: name,
  });
  return (
    <ChatLog firstId={state.messages[0]?.id ?? null}>
      {state.nextBefore !== null && (
        <button
          type="button"
          onClick={actions.loadOlder}
          className={`${BUTTON.secondary} self-center`}
        >
          Voir les messages précédents
        </button>
      )}
      {groups.map((group) => {
        const mine = group.author === "user";
        return (
          <ChatGroup
            key={group.key}
            authorLabel={group.authorLabel}
            startedAt={group.startedAt}
            mine={mine}
            now={now}
            timeZone={timeZone}
          >
            {group.messages.map((message) => (
              <p
                key={message.id}
                className={`${BUBBLE} ${mine ? "bg-accent text-on-accent" : "bg-surface2 text-ink"}`}
              >
                {message.content}
              </p>
            ))}
          </ChatGroup>
        );
      })}
      {exchange?.kind === "typing" && <ChatTyping label={exchange.label} />}
      {exchange?.kind === "streaming" && (
        <ChatStreaming label={exchange.label} text={exchange.text} />
      )}
      {exchange?.kind === "failed" && (
        <div className="flex flex-col items-start gap-2 rounded-xl bg-danger/10 px-3 py-2">
          {exchange.text !== null && (
            <p className={`${BUBBLE} bg-surface2 text-ink`}>{exchange.text}</p>
          )}
          <p role="alert" className="text-sm font-bold text-danger">
            {exchange.message}
          </p>
          <button
            type="button"
            onClick={actions.retry}
            disabled={!canRetry}
            className={BUTTON.secondary}
          >
            {exchange.retryLabel}
          </button>
        </div>
      )}
      {needsAgentResend(state) && (
        <div className="flex flex-col items-start gap-2 rounded-xl bg-warning/10 px-3 py-2">
          <p className="text-sm font-bold text-warning">
            {name} n&apos;a pas répondu à votre dernier message.
          </p>
          <button
            type="button"
            onClick={actions.retry}
            disabled={!canRetry}
            className={BUTTON.secondary}
          >
            Renvoyer
          </button>
        </div>
      )}
    </ChatLog>
  );
}
