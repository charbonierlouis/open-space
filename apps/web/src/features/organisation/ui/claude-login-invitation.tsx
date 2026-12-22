"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { useClaudeLoginAccess } from "./claude-login-access";
import { claudeLoginInvitation } from "./claude-login-invitation-view";

const LOGIN_BUTTON = `min-h-11 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent hover:bg-accent-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:hover:bg-accent ${FOCUS_RING}`;

/**
 * Ce que l'invitation « Claude n'est pas connecté » ajoute à un échec (#216) : le bouton « Se
 * connecter à Claude » (ou, pour un bridge ancien, l'instruction texte). Ne rend rien une fois Claude
 * connecté ou sans lien branché. « Renvoyer » / « Relancer » reste, lui, à la charge de l'appelant
 * (`useResendDisabled`). Après un échec du lancement : le message (alerte), la commande à la main
 * et « Réessayer ». Pendant la connexion, le bouton reste focalisable (`aria-disabled`) et l'état est
 * annoncé (`role="status"`). `describedBy` : id du titre de la carte qui porte le bouton.
 */
export function ClaudeLoginCta({ describedBy }: { describedBy?: string }) {
  const access = useClaudeLoginAccess();
  const invitation = claudeLoginInvitation(access);
  if (access === null || !invitation.visible) return null;
  const { login, failure } = invitation;
  return (
    <>
      {failure && (
        <div role="alert" className="flex flex-col gap-1.5 text-sm text-warning">
          <p>{failure.text}</p>
          {failure.command && (
            <code className="rounded-[10px] bg-surface2 px-3 py-2 font-mono text-[13px] text-muted select-all">
              {failure.command}
            </code>
          )}
        </div>
      )}
      {login && (
        <button
          type="button"
          onClick={login.disabled ? undefined : access.start}
          aria-disabled={login.disabled || undefined}
          aria-describedby={describedBy}
          className={LOGIN_BUTTON}
        >
          {login.label}
        </button>
      )}
      <span role="status" className="sr-only">
        {login?.disabled ? "Connexion à Claude en cours…" : ""}
      </span>
      {invitation.manualHelp && <p className="text-sm text-warning">{invitation.manualHelp}</p>}
    </>
  );
}

/** L'encart ambre autour de l'invitation : absent quand elle n'a rien à montrer (Claude connecté). */
export function ClaudeLoginBox({
  className,
  describedBy,
}: {
  className: string;
  describedBy?: string;
}) {
  if (!claudeLoginInvitation(useClaudeLoginAccess()).visible) return null;
  return (
    <div className={className}>
      <ClaudeLoginCta describedBy={describedBy} />
    </div>
  );
}

/** Faut-il désactiver « Renvoyer » (et son indication) tant que Claude n'est pas connecté (#216) ? */
export function useResendGate(): { disabled: boolean; hint: string | null } {
  const invitation = claudeLoginInvitation(useClaudeLoginAccess());
  return { disabled: invitation.resendDisabled, hint: invitation.hint };
}
