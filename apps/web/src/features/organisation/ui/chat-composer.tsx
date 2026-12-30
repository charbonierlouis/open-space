"use client";

import { useId, useState, type KeyboardEvent, type Ref } from "react";
import { BUTTON } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SendIcon } from "@/shared/ui/icons";
import type { ChatComposerView } from "./chat-composer-view";

/**
 * Champ de saisie et envoi d'une discussion (CEO ou agent). Entrée envoie, Maj+Entrée va à la ligne
 * (et jamais pendant une saisie assistée, `isComposing`). Le champ ne se vide que si le message est
 * enregistré.
 */
export function ChatComposer({
  text,
  onTextChange,
  label,
  view,
  busy,
  error,
  hint,
  onSend,
  onCancel,
  inputRef,
}: {
  text: string;
  onTextChange: (text: string) => void;
  label: string;
  view: ChatComposerView;
  /** Une réponse est attendue : « Arrêter » est proposé. */
  busy: boolean;
  error: string | null;
  hint?: string;
  onSend: (text: string) => Promise<boolean>;
  onCancel: () => void;
  inputRef: Ref<HTMLTextAreaElement>;
}) {
  const [sending, setSending] = useState(false);
  const id = useId();

  const submit = async () => {
    if (!view.canSend || sending) return;
    setSending(true);
    try {
      if (await onSend(text)) onTextChange("");
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void submit();
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="grid gap-2 border-t border-line bg-surface p-3"
    >
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm font-bold text-danger">
          {error}
        </p>
      )}
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <textarea
        id={id}
        ref={inputRef}
        value={text}
        rows={2}
        disabled={view.disabled}
        placeholder={view.placeholder}
        aria-describedby={
          [view.counter ? `${id}-counter` : "", hint ? `${id}-hint` : ""].join(" ").trim() ||
          undefined
        }
        aria-invalid={view.overLimit ? true : undefined}
        onChange={(event) => onTextChange(event.target.value)}
        onKeyDown={onKeyDown}
        className={`max-h-32 w-full resize-none rounded-xl border border-line-strong bg-night px-3 py-2.5 text-sm text-ink placeholder:text-muted disabled:bg-surface2 ${FOCUS_RING}`}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        <p
          id={`${id}-counter`}
          className={`text-xs ${view.overLimit ? "font-bold text-danger" : "text-ink"}`}
        >
          {view.counter}
        </p>
        <div className="flex gap-2">
          {busy && (
            <button type="button" onClick={onCancel} className={BUTTON.secondary}>
              Arrêter
            </button>
          )}
          <button type="submit" disabled={!view.canSend || sending} className={BUTTON.primary}>
            <SendIcon className="size-4" />
            Envoyer
          </button>
        </div>
      </div>
    </form>
  );
}
