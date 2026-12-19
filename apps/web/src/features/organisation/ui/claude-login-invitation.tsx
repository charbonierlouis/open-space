"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { useClaudeLoginAccess } from "./claude-login-access";
import { claudeLoginInvitation } from "./claude-login-invitation-view";

const LOGIN_BUTTON = `min-h-11 rounded-xl bg-[#4F46E5] px-4 text-sm font-bold text-white enabled:hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`;

/**
 * Ce que l'invitation « Claude n'est pas connecté » ajoute à un échec (#216) : le bouton « Se
 * connecter à Claude » (ou, pour un bridge ancien, l'instruction texte). Ne rend rien une fois Claude
 * connecté ou sans lien branché. « Renvoyer » / « Relancer » reste, lui, à la charge de l'appelant
 * (`useResendDisabled`).
 */
export function ClaudeLoginCta() {
  const access = useClaudeLoginAccess();
  const invitation = claudeLoginInvitation(access);
  if (access === null || (invitation.login === null && invitation.manualHelp === null)) return null;
  return (
    <>
      {invitation.login && (
        <button
          type="button"
          onClick={access.start}
          disabled={invitation.login.disabled}
          className={LOGIN_BUTTON}
        >
          {invitation.login.label}
        </button>
      )}
      {invitation.manualHelp && <p className="text-sm text-[#78350F]">{invitation.manualHelp}</p>}
    </>
  );
}

/** Faut-il désactiver « Renvoyer » (et son indication) tant que Claude n'est pas connecté (#216) ? */
export function useResendGate(): { disabled: boolean; hint: string | null } {
  const invitation = claudeLoginInvitation(useClaudeLoginAccess());
  return { disabled: invitation.resendDisabled, hint: invitation.hint };
}
