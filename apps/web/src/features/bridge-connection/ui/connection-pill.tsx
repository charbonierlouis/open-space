"use client";

import { useState, type MouseEventHandler, type Ref } from "react";
import type { BridgeStatus } from "../domain/connection-state";
import { connectionAnnouncement } from "./connection-announcement";
import { connectionPill, type PillTone } from "./connection-pill-view";
import { useSharedBridgeConnection } from "./bridge-connection-provider";

const DOT: Record<PillTone, string> = {
  connected: "bg-emerald-500",
  pending: "bg-amber-500 motion-safe:animate-pulse",
  offline: "bg-zinc-400",
};
const TEXT: Record<PillTone, string> = {
  connected: "text-[#166534]",
  pending: "text-[#92400E]",
  offline: "text-[#5B5A66]",
};

/**
 * Annonce des changements d'état de la connexion, pour la région `aria-live`. Rien au premier
 * rendu : le texte n'apparaît qu'au premier changement de statut. L'état précédent est suivi
 * pendant le rendu (aucun effet nécessaire).
 */
function useConnectionAnnouncement(state: Parameters<typeof connectionAnnouncement>[1]): string {
  const [tracked, setTracked] = useState<{ status: BridgeStatus; text: string }>({
    status: state.status,
    text: "",
  });
  if (tracked.status !== state.status) {
    setTracked({
      status: state.status,
      text: connectionAnnouncement(tracked.status, state) ?? tracked.text,
    });
  }
  return tracked.text;
}

/**
 * Pastille de l'en-tête : état du bridge ; un clic ouvre la fenêtre de connexion. Une région
 * `role="status"` (toujours montée, masquée à l'écran) annonce les changements d'état, même quand
 * la fenêtre de connexion est fermée.
 */
export function ConnectionPill({
  onClick,
  buttonRef,
}: {
  onClick: MouseEventHandler<HTMLButtonElement>;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const { state } = useSharedBridgeConnection();
  const pill = connectionPill(state.status);
  const announcement = useConnectionAnnouncement(state);
  return (
    <>
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
      <button
        ref={buttonRef}
        type="button"
        aria-label={pill.label}
        aria-haspopup="dialog"
        onClick={onClick}
        className={`flex h-12 items-center gap-2 rounded-2xl bg-white px-4 text-sm font-semibold shadow-[0_2px_12px_rgba(28,27,34,0.2)] hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] max-sm:px-3 ${TEXT[pill.tone]}`}
      >
        <span aria-hidden="true" className={`size-2.5 rounded-full ${DOT[pill.tone]}`} />
        <span className="max-sm:hidden">{pill.label}</span>
        <span className="sm:hidden">{pill.compactLabel}</span>
      </button>
    </>
  );
}
