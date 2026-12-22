"use client";

import { useState, type MouseEventHandler, type Ref } from "react";
import { MonitorIcon } from "@/shared/ui/icons";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { FLOATING_SURFACE, navTabClass } from "@/shared/ui/nav-tab";
import { isRestarting, type BridgeState } from "../domain/connection-state";
import { trackAnnouncement, type TrackedAnnouncement } from "./connection-announcement";
import { connectionPill, type PillTone } from "./connection-pill-view";
import { useSharedBridgeConnection } from "./bridge-connection-provider";
import { useClaudeConnection } from "./claude-connection-provider";

const DOT: Record<PillTone, string> = {
  connected: "bg-success",
  pending: "bg-warning motion-safe:animate-pulse",
  offline: "bg-line-strong",
  warning: "bg-warning",
};
const TEXT: Record<PillTone, string> = {
  connected: "text-success",
  pending: "text-warning",
  offline: "text-muted",
  warning: "text-warning",
};

/** Explication au survol quand Claude n'est pas connecté sur l'ordinateur (#163). */
const CLAUDE_SIGNED_OUT_HINT =
  "Claude n'est pas connecté sur cet ordinateur : lancez « claude » puis « /login » dans un terminal, ou « Se reconnecter à Claude… » dans l'app de bureau.";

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
 * « Ordinateur relié » (onglet de la barre ou bouton de l'en-tête) : état du bridge ; un clic ouvre la fenêtre de connexion. Tant qu'aucune
 * fenêtre n'est ouverte (`announce`), elle porte la région d'annonce des changements d'état ; une
 * fenêtre ouverte rend l'en-tête inerte et héberge alors sa propre région (`ConnectionAnnouncer`).
 */
export function ConnectionPill({
  onClick,
  buttonRef,
  announce = true,
  variant = "header",
  active = false,
}: {
  onClick: MouseEventHandler<HTMLButtonElement>;
  buttonRef?: Ref<HTMLButtonElement>;
  announce?: boolean;
  variant?: "bar" | "header";
  /** La fenêtre de connexion est ouverte : l'onglet de la barre est marqué. */
  active?: boolean;
}) {
  const { state } = useSharedBridgeConnection();
  const { signIn, login } = useClaudeConnection();
  const pill = connectionPill(state.status, signIn, isRestarting(state), login.phase);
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
        aria-current={active ? "true" : undefined}
        className={
          variant === "bar"
            ? `${navTabClass(active)} !w-[6.75rem] text-[11px]`
            : `flex h-12 items-center gap-2 rounded-2xl px-3 text-sm font-semibold text-ink hover:bg-surface2 ${FLOATING_SURFACE} ${FOCUS_RING}`
        }
      >
        <span aria-hidden="true" className="relative">
          <MonitorIcon className="size-[22px]" />
          <span
            className={`absolute -top-1 -right-1 size-2.5 rounded-full ring-2 ring-surface ${DOT[pill.tone]}`}
          />
        </span>
        {variant === "bar" ? (
          <span>{pill.label}</span>
        ) : (
          <span className={`${TEXT[pill.tone]} max-[359px]:sr-only`}>{pill.compactLabel}</span>
        )}
      </button>
    </>
  );
}
