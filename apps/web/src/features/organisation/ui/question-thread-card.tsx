"use client";

import { useId, useRef, useState } from "react";
import type { Id } from "@open-space/shared/domain";
import { BUTTON } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { QuestionAnswerRequest } from "../application/organisation-api";
import type { TaskChangeFailure } from "../application/task-commands-from-browser";
import type { Result } from "../domain/result";
import type { TaskView } from "../domain/task";
import { MAX_AGENT_ANSWER_LENGTH, validateAnswer } from "../domain/task-question";
import { answerFailure, type AnswerFailureView, type QuestionThread } from "./task-question-view";

export type AnswerQuestion = (
  taskId: Id,
  request: QuestionAnswerRequest,
) => Promise<Result<TaskView, TaskChangeFailure>>;

const BUBBLE = "rounded-xl border px-3 py-2 text-sm break-words whitespace-pre-wrap text-ink";

/**
 * Les questions d'un agent sur une tâche (maquette Figma #260) : la question en attente et le champ de
 * réponse, puis les échanges passés. La région vocale est toujours montée : la question qui arrive et
 * l'issue de l'envoi sont annoncées.
 */
export function QuestionThreadCard({
  agentName,
  thread,
  onAnswer,
}: {
  agentName: string;
  thread: QuestionThread;
  onAnswer: AnswerQuestion;
}) {
  const uid = useId();
  const [notice, setNotice] = useState<{ tone: "success" | "info"; text: string } | null>(null);
  const { pending, exchanges } = thread;
  // Une nouvelle question remplace le message de la précédente.
  const shownNotice = pending === null ? notice : null;

  return (
    <section
      aria-labelledby={`${uid}-title`}
      className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface2 p-4"
    >
      <h3 id={`${uid}-title`} className="text-sm font-bold break-words">
        Questions sur « {thread.taskTitle} »
      </h3>

      {exchanges.map((exchange) => (
        <dl key={`${exchange.askedAt}:${exchange.answeredAt}`} className="flex flex-col gap-2">
          <dt className={`${BUBBLE} border-line bg-night`}>
            <span className="sr-only">Question de {agentName} : </span>
            {exchange.question}
          </dt>
          <dd className={`${BUBBLE} border-accent bg-accent/10`}>
            <span className="sr-only">Votre réponse : </span>
            {exchange.answer}
          </dd>
        </dl>
      ))}

      <div role="status" className="flex flex-col gap-2.5">
        {pending && (
          <>
            <p className="rounded-xl border border-warning bg-warning/10 px-3 py-2 text-sm font-bold text-warning">
              <span aria-hidden="true">✋ </span>
              {agentName} attend votre réponse
            </p>
            <p className={`${BUBBLE} border-line bg-night`}>{pending.text}</p>
          </>
        )}
        {shownNotice && (
          <p
            className={`rounded-xl border px-3 py-2 text-sm font-medium ${
              shownNotice.tone === "success"
                ? "border-success bg-success/10 text-success"
                : "border-accent bg-accent/10 text-accent"
            }`}
          >
            {shownNotice.tone === "success" && <span aria-hidden="true">✓ </span>}
            {shownNotice.text}
          </p>
        )}
      </div>

      {pending && (
        <AnswerForm
          key={pending.attemptId}
          onSubmit={async (answer) => {
            const sent = await onAnswer(thread.taskId, { attemptId: pending.attemptId, answer });
            if (sent.ok) {
              setNotice({
                tone: "success",
                text: `Réponse envoyée. ${agentName} reprend sa tâche.`,
              });
              return null;
            }
            const failure = answerFailure(sent.error);
            if (failure.place === "notice") setNotice({ tone: "info", text: failure.message });
            return failure;
          }}
        />
      )}
    </section>
  );
}

/** Champ de réponse : bouton ou Ctrl+Entrée (Cmd+Entrée sur Mac) ; la saisie survit à un échec. */
function AnswerForm({
  onSubmit,
}: {
  onSubmit: (answer: string) => Promise<AnswerFailureView | null>;
}) {
  const uid = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<AnswerFailureView | null>(null);

  const submit = async () => {
    if (sending) return;
    const checked = validateAnswer(answer);
    if (!checked.ok) {
      setFailure({ place: "field", message: checked.error.message });
      field.current?.focus();
      return;
    }
    setSending(true);
    setFailure(null);
    setFailure(await onSubmit(checked.value));
    setSending(false);
  };
  const invalid = failure?.place === "field";

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label htmlFor={`${uid}-answer`} className="text-sm font-bold">
        Votre réponse
      </label>
      <textarea
        ref={field}
        id={`${uid}-answer`}
        value={answer}
        rows={3}
        maxLength={MAX_AGENT_ANSWER_LENGTH}
        aria-invalid={invalid}
        aria-describedby={failure ? `${uid}-error` : `${uid}-hint`}
        onChange={(event) => {
          setAnswer(event.target.value);
          if (failure) setFailure(null);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          void submit();
        }}
        className={`min-h-20 w-full resize-y rounded-xl border bg-night px-3 py-2 text-sm text-ink ${
          invalid ? "border-danger" : "border-line-strong"
        } ${FOCUS_RING}`}
      />
      {failure && (
        <p id={`${uid}-error`} role="alert" className="text-sm font-bold text-danger">
          {failure.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" aria-disabled={sending} className={BUTTON.primary}>
          {sending ? "Envoi…" : "Envoyer la réponse"}
        </button>
        <span id={`${uid}-hint`} className="text-xs text-muted">
          Ctrl+Entrée pour envoyer
        </span>
      </div>
    </form>
  );
}
