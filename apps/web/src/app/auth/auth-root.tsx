import { ClerkProvider } from "@clerk/nextjs";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { AuthModeProvider } from "./auth-mode-context";
import { chooseAuthMode } from "./auth-mode";
import { clerkAppearance } from "./clerk-appearance";
import { openSpaceLocalization } from "./clerk-localization";
import { AFTER_SIGN_UP_PATH, SIGN_IN_PATH, SIGN_UP_PATH } from "./access-decision";

/**
 * Racine d'authentification : choisit le mode à chaque requête (les clés sont lues à l'exécution,
 * jamais figées par `next build`) et n'ajoute `ClerkProvider` que si les deux clés existent, de sorte
 * que `next build` et la CI n'ont besoin d'aucune clé Clerk.
 */
export async function AuthRoot({ children }: { children: ReactNode }) {
  await connection();
  const mode = chooseAuthMode(process.env);
  const content = <AuthModeProvider mode={mode}>{children}</AuthModeProvider>;
  if (mode !== "clerk") return content;
  return (
    <ClerkProvider
      localization={openSpaceLocalization}
      appearance={clerkAppearance}
      signInUrl={SIGN_IN_PATH}
      signUpUrl={SIGN_UP_PATH}
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl={AFTER_SIGN_UP_PATH}
    >
      {content}
    </ClerkProvider>
  );
}
