"use client";

import { useClerk } from "@clerk/nextjs";
import type { ReactNode } from "react";
import { CompanyProvider } from "@/features/organisation/ui/company-provider";
import { SIGN_IN_PATH } from "./access-decision";
import { useAuthMode } from "./auth-mode-context";

/** Bouton de déconnexion proposé quand la session Clerk est invalide (401 persistant). */
function SignOutButton({ onSignOut }: { onSignOut: () => void }) {
  const clerk = useClerk();
  return (
    <button
      type="button"
      className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-[#3F3E4A]"
      onClick={() => {
        onSignOut();
        void clerk.signOut({ redirectUrl: SIGN_IN_PATH });
      }}
    >
      Se déconnecter
    </button>
  );
}

/** `CompanyProvider` branché sur le mode de connexion : reprise de session et déconnexion Clerk. */
export function CompanySession({ children }: { children: ReactNode }) {
  const clerk = useAuthMode() === "clerk";
  return (
    <CompanyProvider
      clerk={clerk}
      renderInvalidSession={clerk ? (reset) => <SignOutButton onSignOut={reset} /> : undefined}
    >
      {children}
    </CompanyProvider>
  );
}
