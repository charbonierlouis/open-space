"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Id } from "@open-space/shared/domain";
import type { ProposalCorrections } from "../application/conversation-api";
import { MAX_CHAT_TITLE_LENGTH } from "../domain/ceo-chat";
import type { ConversationMessage } from "../domain/conversation";
import { CheckIcon } from "@/shared/ui/icons";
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

const BUTTON = `rounded-xl px-3 py-2 text-sm font-bold ${FOCUS_RING} disabled:cursor-not-allowed disabled:opacity-60`;
const PRIMARY = `${BUTTON} min-h-11 bg-[#4F46E5] text-white hover:bg-[#4338CA]`;
const SECONDARY = `${BUTTON} min-h-11 bg-white text-[#1C1B22] ring-1 ring-[#CFCBC0] hover:bg-zinc-100`;
const FIELD = `w-full rounded-lg bg-white px-3 py-2 text-sm text-[#1C1B22] ring-1 ring-[#8B8798] ${FOCUS_RING}`;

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
        <label htmlFor={`${id}-title`} className="text-xs font-bold text-[#3F3D4A]">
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
          <p id={`${id}-title-error`} className="text-xs font-bold text-[#B91C1C]">
            {errors.title}
          </p>
        )}
      </div>
      <div className="grid gap-1">
        <label htmlFor={`${id}-description`} className="text-xs font-bold text-[#3F3D4A]">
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
        <label htmlFor={`${id}-agent`} className="text-xs font-bold text-[#3F3D4A]">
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
          <p id={`${id}-agent-error`} className="text-xs font-bold text-[#B91C1C]">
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
 * Carte « Tâche proposée » ou « Routine proposée » : le titre, la consigne, le bureau, l'agent et la
 * raison du choix ; pour une routine, aussi le planning et les prochaines exécutions. Puis Créer (la
 * tâche ou la routine), Modifier (tâches seulement) et Non merci. Rien n'est créé sans clic. Tout le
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
  const isRoutine = card.kind === "routine";
  const form = !isRoutine && editing && card.status === "pending";
  const errorId = useId();
  const kindLabel = isRoutine ? "Routine proposée" : "Tâche proposée";

  return (
    <article
      aria-label={`${kindLabel} : ${card.title}`}
      className="mt-2 rounded-2xl bg-white p-3 text-[#1C1B22] shadow-sm ring-1 ring-[#CFCBC0]"
    >
      <p className="text-xs font-bold tracking-wide text-[#4338CA] uppercase">{kindLabel}</p>
      <h3 className="mt-1 text-sm font-bold break-words">{card.title}</h3>
      {card.description && !form && (
        <p className="mt-1 line-clamp-4 text-sm break-words whitespace-pre-wrap text-[#3F3D4A]">
          {card.description}
        </p>
      )}
      {!form && (
        <dl className="mt-2 grid gap-1 text-sm">
          <div className="flex gap-2">
            <dt className="shrink-0 font-bold text-[#3F3D4A]">Bureau</dt>
            <dd className="min-w-0 break-words">{card.officeName}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="shrink-0 font-bold text-[#3F3D4A]">Agent</dt>
            <dd className="min-w-0 break-words">{card.agentName}</dd>
          </div>
          {card.schedule !== null && (
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold text-[#3F3D4A]">Planning</dt>
              <dd className="min-w-0 break-words">{card.schedule}</dd>
            </div>
          )}
          {card.nextRuns.length > 0 && (
            <div className="flex gap-2">
              <dt className="shrink-0 font-bold text-[#3F3D4A]">Prochaines exécutions</dt>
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
            <dt className="shrink-0 font-bold text-[#3F3D4A]">Pourquoi</dt>
            <dd className="min-w-0 break-words">{card.reason}</dd>
          </div>
        </dl>
      )}

      {card.error && (
        <p
          id={errorId}
          role="alert"
          className="mt-2 rounded-lg bg-[#FEE2E2] px-3 py-2 text-sm font-bold text-[#7F1D1D]"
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
          onSubmit={(corrections) => onAccept(message.id, corrections)}
        />
      ) : card.status === "pending" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!card.actions.create}
            onClick={() => onAccept(message.id)}
            className={PRIMARY}
          >
            {card.createLabel}
          </button>
          {!isRoutine && (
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
            onClick={() => onDecline(message.id)}
            className={SECONDARY}
          >
            Non merci
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p
            className={`flex items-center gap-1 text-sm font-bold ${card.status === "accepted" ? "text-[#14532D]" : "text-[#3F3D4A]"}`}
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
