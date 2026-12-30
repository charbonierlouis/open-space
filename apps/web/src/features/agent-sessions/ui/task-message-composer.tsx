"use client";

import { useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { BUTTON } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { JournalEntry } from "../domain/activity-journal";
import { isDelivered, taskMessageView, type TaskMessageViewInput } from "./task-message-view";

/** La tâche en cours à qui écrire. */
export interface TaskMessageTarget {
  readonly taskId: string;
  readonly attemptId: string;
}

/**
 * Champ « Écrire à… » de l'onglet « En direct » (#421). Il reste affiché tant qu'un texte n'est pas
 * parti, même si la tâche se termine : rien de saisi n'est perdu.
 */
export function TaskMessageComposer({
  name,
  availability,
  target,
  paused = false,
  entries,
  onSend,
  actions,
}: {
  name: string;
  availability: TaskMessageViewInput["availability"];
  target: TaskMessageTarget | null;
  /** La tâche est en pause (#423). */
  paused?: boolean;
  entries: readonly JournalEntry[];
  /** `false` : rien n'est parti (ordinateur non relié). */
  onSend: (message: TaskMessageTarget & { messageId: string; text: string }) => boolean;
  /** Autres actions sur la tâche, à côté de « Envoyer » (#423). */
  actions?: ReactNode;
}) {
  const uid = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const [attempt, setAttempt] = useState<TaskMessageViewInput["attempt"]>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const entry = attempt
    ? entries.find((known) => known.messageId === attempt.messageId)
    : undefined;
  const view = taskMessageView({
    name,
    availability,
    running: target !== null,
    paused,
    draft,
    attempt,
    entry,
  });
  // Arrivé à l'agent : le champ est vidé. L'envoi reste retenu pour annoncer la réception.
  const [clearedId, setClearedId] = useState<string | null>(null);
  if (attempt && isDelivered(entry?.delivery) && clearedId !== attempt.messageId) {
    setClearedId(attempt.messageId);
    setDraft("");
  }

  if (!view.visible) return null;

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!view.canSend || !target) return;
    // Sans réponse du bridge, le même identifiant évite une double transmission.
    const messageId =
      attempt && entry?.delivery === "unconfirmed" ? attempt.messageId : crypto.randomUUID();
    const sent = onSend({ ...target, messageId, text: draft });
    setAttempt({ messageId, sent });
    setCopied(null);
    field.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) submit(event);
  };
  const copy = () => {
    navigator.clipboard.writeText(draft).then(
      () => setCopied("Message copié."),
      () => setCopied("Copie impossible : sélectionnez le texte du champ."),
    );
  };
  const invalid = view.tooLong !== null;

  return (
    <form onSubmit={submit} className="mx-6 mb-4 max-sm:mx-5">
      <label htmlFor={uid} className="mb-1 block text-sm font-bold">
        {view.label}
      </label>
      <textarea
        id={uid}
        ref={field}
        value={draft}
        rows={3}
        disabled={view.disabled}
        readOnly={view.readOnly}
        placeholder={view.placeholder}
        aria-describedby={`${uid}-help${view.notice ? ` ${uid}-notice` : ""}${invalid ? ` ${uid}-long` : ""}`}
        aria-invalid={invalid ? true : undefined}
        onChange={(event) => {
          setDraft(event.target.value);
          setAttempt(null);
          setCopied(null);
        }}
        onKeyDown={onKeyDown}
        className={`w-full rounded-xl border bg-surface2 p-3 text-sm text-ink placeholder:text-muted disabled:opacity-50 ${invalid ? "border-danger" : "border-line-strong"} ${FOCUS_RING}`}
      />
      <p id={`${uid}-help`} className="text-xs text-muted">
        {view.help}
      </p>
      {view.tooLong && (
        <p id={`${uid}-long`} role="status" className="mt-1 text-sm font-bold text-danger">
          {view.tooLong}
        </p>
      )}
      {view.notice && (
        <p id={`${uid}-notice`} role="status" className="mt-2 text-sm text-ink">
          {view.notice}
        </p>
      )}
      {view.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {view.error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" className={BUTTON.primary} disabled={!view.canSend}>
          {view.sendLabel}
        </button>
        {view.canCopy && (
          <button type="button" className={BUTTON.secondary} onClick={copy}>
            Copier mon message
          </button>
        )}
        {actions}
      </div>
      <p role="status" className="sr-only">
        {copied ?? view.announcement}
      </p>
    </form>
  );
}
