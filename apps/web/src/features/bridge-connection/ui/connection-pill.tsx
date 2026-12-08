"use client";

import { useEffect, useState, type MouseEventHandler, type Ref } from "react";
import { WatchClaudeSignIn } from "../application/watch-claude-sign-in";
import type { BridgeChannel } from "../application/bridge-channel";
import type { ClaudeSignIn } from "../domain/claude-sign-in";
import { isRestarting, type BridgeState, type BridgeStatus } from "../domain/connection-state";
import { BrowserScheduler } from "../infrastructure/browser-scheduler";
import { trackAnnouncement, type TrackedAnnouncement } from "./connection-announcement";
import { connectionPill, type PillTone } from "./connection-pill-view";
import { useSharedBridgeConnection } from "./bridge-connection-provider";

const DOT: Record<PillTone, string> = {
  connected: "bg-emerald-500",
  pending: "bg-amber-500 motion-safe:animate-pulse",
  offline: "bg-zinc-400",
  warning: "bg-amber-500",
};
const TEXT: Record<PillTone, string> = {
  connected: "text-[#166534]",
  pending: "text-[#92400E]",
  offline: "text-[#5B5A66]",
  warning: "text-[#92400E]",
};

/** Explication au survol quand Claude n'est pas connecté sur l'ordinateur (#163). */
const CLAUDE_SIGNED_OUT_HINT =
  "Claude n'est pas connecté sur cet ordinateur : lancez « claude » puis « /login » dans un terminal, ou « Se reconnecter à Claude… » dans l'app de bureau.";

/** Connexion de Claude sur l'ordinateur, suivie seulement tant que le bridge est relié (#163). */
function useClaudeSignIn(channel: BridgeChannel, status: BridgeStatus): ClaudeSignIn {
  const [signIn, setSignIn] = useState<ClaudeSignIn>("unknown");
  const linked = status === "connected";
  useEffect(() => {
    if (!linked) return;
    const stop = new WatchClaudeSignIn(channel, new BrowserScheduler()).start(setSignIn);
    return () => {
      stop();
      setSignIn("unknown");
    };
  }, [channel, linked]);
  return linked ? signIn : "unknown";
}

/**
 * Annonce des changements d'état de la connexion, pour la région `aria-live`. Rien au premier
 * rendu : le texte n'apparaît qu'au premier changement de statut. L'état précédent est suivi
 * pendant le rendu (aucun effet nécessaire).
 */
function useConnectionAnnouncement(state: BridgeState): string {
  const [tracked, setTracked] = useState<TrackedAnnouncement>({
    status: state.status,
    text: "",
  });
  const next = trackAnnouncement(tracked, state);
  if (next !== tracked) setTracked(next);
  return next.text;
}

/**
 * Région d'annonce vocale (`role="status"`, masquée à l'écran) des changements d'état de la
 * connexion. Montée à un seul endroit à la fois : dans l'en-tête, ou dans la fenêtre ouverte
 * (l'en-tête est alors inerte, voir `announcementHost`).
 */
export function ConnectionAnnouncer() {
  const { state } = useSharedBridgeConnection();
  const announcement = useConnectionAnnouncement(state);
  return (
    <span role="status" aria-live="polite" className="sr-only">
      {announcement}
    </span>
  );
}

/**
 * Pastille de l'en-tête : état du bridge ; un clic ouvre la fenêtre de connexion. Tant qu'aucune
 * fenêtre n'est ouverte (`announce`), elle porte la région d'annonce des changements d'état ; une
 * fenêtre ouverte rend l'en-tête inerte et héberge alors sa propre région (`ConnectionAnnouncer`).
 */
export function ConnectionPill({
  onClick,
  buttonRef,
  announce = true,
}: {
  onClick: MouseEventHandler<HTMLButtonElement>;
  buttonRef?: Ref<HTMLButtonElement>;
  announce?: boolean;
}) {
  const { state, channel } = useSharedBridgeConnection();
  const claude = useClaudeSignIn(channel, state.status);
  const pill = connectionPill(state.status, claude, isRestarting(state));
  return (
    <>
      {announce && <ConnectionAnnouncer />}
      <button
        ref={buttonRef}
        type="button"
        aria-label={pill.label}
        title={pill.tone === "warning" ? CLAUDE_SIGNED_OUT_HINT : undefined}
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
