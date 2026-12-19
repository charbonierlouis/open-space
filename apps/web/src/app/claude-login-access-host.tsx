"use client";

import { useMemo, type ReactNode } from "react";
import { useClaudeConnection } from "@/features/bridge-connection/ui/claude-connection-provider";
import { ClaudeLoginAccessProvider } from "@/features/organisation/ui/claude-login-access";

/**
 * Seul endroit qui relie la connexion de Claude (`bridge-connection`) aux invitations de
 * l'organisation (chat du CEO, décision, tâche échouée) : #216. Les contextes ne s'importent pas
 * entre eux, `src/app` traduit l'état en la structure que l'organisation attend.
 */
export function ClaudeLoginAccessHost({ children }: { children: ReactNode }) {
  const { signIn, login, supported, linked, startLogin } = useClaudeConnection();
  const value = useMemo(
    () => ({
      connected: signIn === "signed_in",
      // Un bridge relié à jour sait ouvrir la connexion ; sinon : instruction texte.
      canStart: linked && supported,
      busy: login.phase === "starting" || login.phase === "waiting",
      failure: login.phase === "failed" ? login.reason : null,
      start: startLogin,
    }),
    [signIn, login, supported, linked, startLogin],
  );
  return <ClaudeLoginAccessProvider value={value}>{children}</ClaudeLoginAccessProvider>;
}
