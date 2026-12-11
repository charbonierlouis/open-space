"use client";

import { useId, useState, type KeyboardEvent, type Ref } from "react";
import type { CeoChatAvailability, Exchange } from "../application/ceo-chat";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SendIcon } from "@/shared/ui/icons";
import { composerView } from "./ceo-chat-view";

/**
 * Champ de saisie et envoi. Entrée envoie, Maj+Entrée va à la ligne (et jamais pendant une saisie
 * assistée, `isComposing`). Le champ ne se vide que si le message est enregistré.
 */
export function CeoChatComposer({
  text,
  onTextChange,
  availability,
  exchange,
  sendError,
  onSend,
  onCancel,
  inputRef,
}: {
  text: string;
  onTextChange: (text: string) => void;
  availability: CeoChatAvailability;
  exchange: Exchange | null;
  sendError: string | null;
  onSend: (text: string) => Promise<boolean>;
  onCancel: () => void;
  inputRef: Ref<HTMLTextAreaElement>;
}) {
  const [sending, setSending] = useState(false);
  const id = useId();
  const view = composerView({ text, availability, exchange });
  const busy = exchange !== null && exchange.phase !== "failed";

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
      className="grid gap-2 border-t border-[#E6E3DC] bg-white p-3"
    >
      {sendError && (
        <p
          role="alert"
          className="rounded-lg bg-[#FEE2E2] px-3 py-2 text-sm font-bold text-[#7F1D1D]"
        >
          {sendError}
        </p>
      )}
      <label htmlFor={id} className="sr-only">
        Votre message au CEO
      </label>
      <textarea
        id={id}
        ref={inputRef}
        value={text}
        rows={2}
        disabled={view.disabled}
        placeholder={view.placeholder}
        aria-describedby={view.counter ? `${id}-counter` : undefined}
        aria-invalid={view.overLimit ? true : undefined}
        onChange={(event) => onTextChange(event.target.value)}
        onKeyDown={onKeyDown}
        className={`max-h-32 w-full resize-none rounded-xl bg-white px-3 py-2 text-sm text-[#1C1B22] ring-1 ring-[#8B8798] placeholder:text-[#5B5A66] disabled:bg-zinc-100 ${FOCUS_RING}`}
      />
      <div className="flex items-center justify-between gap-2">
        <p
          id={`${id}-counter`}
          className={`text-xs ${view.overLimit ? "font-bold text-[#B91C1C]" : "text-[#3F3D4A]"}`}
        >
          {view.counter}
        </p>
        <div className="flex gap-2">
          {busy && (
            <button
              type="button"
              onClick={onCancel}
              className={`min-h-11 rounded-xl bg-white px-3 py-2 text-sm font-bold text-[#1C1B22] ring-1 ring-[#CFCBC0] hover:bg-zinc-100 ${FOCUS_RING}`}
            >
              Arrêter
            </button>
          )}
          <button
            type="submit"
            disabled={!view.canSend || sending}
            className={`flex min-h-11 items-center gap-2 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
          >
            <SendIcon className="size-4" />
            Envoyer
          </button>
        </div>
      </div>
    </form>
  );
}
