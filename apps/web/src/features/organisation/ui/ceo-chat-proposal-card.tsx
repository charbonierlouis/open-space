"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Id } from "@open-space/shared/domain";
import type { ProposalCorrections } from "../application/conversation-api";
import { MAX_CHAT_TITLE_LENGTH } from "../domain/ceo-chat";
import type { ConversationMessage } from "../domain/conversation";
import { CheckIcon } from "@/shared/ui/icons";
import { BUTTON as ACTION } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { agentLabel } from "./task-assign-view";
import {
  proposalCorrections,
  type ProposalCardView,
  type ProposalDraftErrors,
} from "./ceo-chat-view";

/** Agent de l'équipe parmi lesquels « Modifier » laisse choisir. */
export interface ChatTeamMember {
  readonly agentId: Id;
  readonly name: string;
  readonly role: string;
  readonly officeId: Id;
  readonly officeName: string;
}

const PRIMARY = ACTION.primary;
const SECONDARY = ACTION.secondary;
const FIELD = `min-h-11 w-full rounded-xl border border-line-strong bg-night px-3 py-2 text-sm text-ink ${FOCUS_RING}`;

/**
 * Formulaire « Modifier » : le titre, la description et l'agent proposés, corrigeables avant de créer
 * la tâche. Seuls les champs changés partent au serveur, qui revalide tout.
 */
function EditForm({
  message,
  card,
  team,
  onSubmit,
  onCancel,
}: {
  message: ConversationMessage;
  card: ProposalCardView;
  team: readonly ChatTeamMember[];
  onSubmit: (corrections: ProposalCorrections) => void;
  onCancel: () => void;
}) {
  const task = (message.proposal as Extract<ConversationMessage["proposal"], { task: unknown }>)
    .task;
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [agentId, setAgentId] = useState(task.agentId);
  const [errors, setErrors] = useState<ProposalDraftErrors>({});
  const titleRef = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => titleRef.current?.focus(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const checked = proposalCorrections(task, { title, description, agentId }, team);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    onSubmit(checked.value);
  };

  // Échap referme le formulaire, pas toute la discussion.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    onCancel();
  };

  return (
    <form onSubmit={submit} onKeyDown={onKeyDown} className="mt-3 grid gap-3" noValidate>
      <div className="grid gap-1">
        <label htmlFor={`${id}-title`} className="text-xs font-bold text-ink">
          Titre
        </label>
        <input
          id={`${id}-title`}
          ref={titleRef}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          aria-invalid={errors.title ? true : undefined}
          aria-describedby={errors.title ? `${id}-title-error` : undefined}
          maxLength={MAX_CHAT_TITLE_LENGTH + 20}
          className={FIELD}
        />
        {errors.title && (
          <p id={`${id}-title-error`} className="text-xs font-bold text-danger">
            {errors.title}
          </p>
        )}
      </div>
      <div className="grid gap-1">
        <label htmlFor={`${id}-description`} className="text-xs font-bold text-ink">
          Description
        </label>
        <textarea
          id={`${id}-description`}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={3}
          className={FIELD}
        />
      </div>
      <div className="grid gap-1">
        <label htmlFor={`${id}-agent`} className="text-xs font-bold text-ink">
          Agent
        </label>
        <select
          id={`${id}-agent`}
          value={agentId}
          onChange={(event) => setAgentId(event.target.value)}
          aria-invalid={errors.agentId ? true : undefined}
          aria-describedby={errors.agentId ? `${id}-agent-error` : undefined}
          className={FIELD}
        >
          {team.map((member) => (
            <option key={member.agentId} value={member.agentId}>
              {agentLabel(member, { office: member.officeName })}
            </option>
          ))}
        </select>
        {errors.agentId && (
          <p id={`${id}-agent-error`} className="text-xs font-bold text-danger">
            {errors.agentId}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={card.busy} className={PRIMARY}>
          {card.createLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={card.busy} className={SECONDARY}>
          Annuler
        </button>
      </div>
    </form>
  );
}

/**
 * Carte « Tâche proposée », « Routine proposée » ou « Recrutement proposé » : le titre (ou le métier),
 * la consigne, le bureau, l'agent et la raison du choix ; pour une routine, aussi le planning et les
 * prochaines exécutions. Puis Créer ou Accepter, Modifier (tâches seulement), Non merci ou Refuser. Rien n'est créé sans clic. Tout le
 * texte vient du modèle : affiché en texte brut (React échappe), jamais en HTML.
 */
export function CeoChatProposalCard({
  message,
  card,
  team,
  onAccept,
  onDecline,
  onOpenTask,
}: {
  message: ConversationMessage;
  card: ProposalCardView;
  team: readonly ChatTeamMember[];
  onAccept: (messageId: Id, corrections?: ProposalCorrections) => void;
  onDecline: (messageId: Id) => void;
  onOpenTask: (taskId: Id) => void;
}) {
  const [editing, setEditing] = useState(false);
  const editable = card.kind === "task";
  const form = editable && editing && card.status === "pending";
  const errorId = useId();
  const resultRef = useRef<HTMLParagraphElement>(null);
  const answered = useRef(false);

  // Les boutons disparaissent une fois la réponse enregistrée : le focus va au résultat, sauf si
  // l'utilisateur l'a déjà placé ailleurs.
  useEffect(() => {
    if (card.status === "pending" || !answered.current) return;
    answered.current = false;
    const active = document.activeElement;
    if (active === null || active === document.body) resultRef.current?.focus();
  }, [card.status]);

  const accept = (corrections?: ProposalCorrections) => {
    answered.current = true;
    if (corrections) onAccept(message.id, corrections);
    else onAccept(message.id);
  };
  const decline = () => {
    answered.current = true;
    onDecline(message.id);
  };

  return (
    <article
      aria-label={`${card.kindLabel} : ${card.title}`}
      className="mt-2 rounded-xl border border-accent bg-surface2 p-3 text-ink"
    >
      <p className="text-xs font-bold tracking-wide text-accent uppercase">{card.kindLabel}</p>
      <h3 className="mt-1 text-sm font-bold break-words">{card.title}</h3>
      {card.description && !form && (
        <p className="mt-1 line-clamp-4 text-sm break-words whitespace-pre-wrap text-ink">
          {card.description}
        </p>
      )}
      {!form && (
        <dl className="mt-2 grid grid-cols-1 gap-1 text-sm">
          <div className="flex gap-2">
            <dt className="shrink-0 font-bold text-ink">Bureau</dt>
            <dd className="min-w-0 break-words">{card.officeName}</dd>
          </div>
          {card.agentName !== null && (
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold text-ink">Agent</dt>
              <dd className="min-w-0 break-words">{card.agentName}</dd>
            </div>
          )}
          {card.schedule !== null && (
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold text-ink">Planning</dt>
              <dd className="min-w-0 break-words">{card.schedule}</dd>
            </div>
          )}
          {card.nextRuns.length > 0 && (
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold text-ink">Prochaines exécutions</dt>
              <dd className="min-w-0">
                <ul className="list-disc pl-4">
                  {card.nextRuns.map((run) => (
                    <li key={run} className="break-words">
                      {run}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
          <div className="flex gap-2">
            <dt className="shrink-0 font-bold text-ink">Pourquoi</dt>
            <dd
              className={`min-w-0 break-words ${card.kind === "recruitment" ? "line-clamp-4" : ""}`}
            >
              {card.reason}
            </dd>
          </div>
        </dl>
      )}

      {card.error && (
        <p
          id={errorId}
          role="alert"
          className="mt-2 rounded-lg bg-danger/10 px-3 py-2 text-sm font-bold text-danger"
        >
          {card.error}
        </p>
      )}

      {form ? (
        <EditForm
          message={message}
          card={card}
          team={team}
          onCancel={() => setEditing(false)}
          onSubmit={accept}
        />
      ) : card.status === "pending" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!card.actions.create}
            onClick={() => accept()}
            className={PRIMARY}
          >
            {card.createLabel}
          </button>
          {editable && (
            <button
              type="button"
              disabled={!card.actions.edit}
              onClick={() => setEditing(true)}
              className={SECONDARY}
            >
              Modifier
            </button>
          )}
          <button
            type="button"
            disabled={!card.actions.decline}
            onClick={decline}
            className={SECONDARY}
          >
            {card.declineLabel}
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p
            ref={resultRef}
            tabIndex={-1}
            className={`flex items-center gap-1 rounded-sm text-sm font-bold ${FOCUS_RING} ${card.status === "accepted" ? "text-success" : "text-ink"}`}
          >
            {card.status === "accepted" && <CheckIcon className="size-4" />}
            {card.statusLabel}
          </p>
          {card.taskId && (
            <button type="button" onClick={() => onOpenTask(card.taskId!)} className={SECONDARY}>
              Voir la tâche
            </button>
          )}
        </div>
      )}
    </article>
  );
}
