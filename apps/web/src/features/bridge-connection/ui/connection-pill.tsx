"use client";

import type { MouseEventHandler } from "react";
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

/** Pastille de l'en-tête : état du bridge ; un clic ouvre la fenêtre de connexion. */
export function ConnectionPill({ onClick }: { onClick: MouseEventHandler<HTMLButtonElement> }) {
  const { state } = useSharedBridgeConnection();
  const pill = connectionPill(state.status);
  return (
    <button
      type="button"
      aria-label={pill.label}
      aria-haspopup="dialog"
      onClick={onClick}
      className={`flex h-12 items-center gap-2 rounded-2xl bg-white px-4 text-sm font-semibold shadow-[0_2px_12px_rgba(28,27,34,0.2)] hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white max-sm:px-3 ${TEXT[pill.tone]}`}
    >
      <span aria-hidden="true" className={`size-2.5 rounded-full ${DOT[pill.tone]}`} />
      <span className="max-sm:hidden">{pill.label}</span>
      <span className="sm:hidden">{pill.compactLabel}</span>
    </button>
  );
}
