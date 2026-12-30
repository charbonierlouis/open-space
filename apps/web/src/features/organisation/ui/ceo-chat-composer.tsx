"use client";

import type { Ref } from "react";
import type { CeoChatAvailability, Exchange } from "../application/ceo-chat";
import { ChatComposer } from "./chat-composer";
import { composerView } from "./ceo-chat-view";

/** Champ de saisie du CEO : le champ commun, avec ses textes. */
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
  return (
    <ChatComposer
      text={text}
      onTextChange={onTextChange}
      label="Votre message au CEO"
      view={composerView({ text, availability, exchange })}
      busy={exchange !== null && exchange.phase !== "failed"}
      error={sendError}
      onSend={onSend}
      onCancel={onCancel}
      inputRef={inputRef}
    />
  );
}
