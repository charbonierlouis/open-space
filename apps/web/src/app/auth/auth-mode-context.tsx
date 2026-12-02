"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { AuthMode } from "./auth-mode";

const AuthModeContext = createContext<AuthMode>("unconfigured");

/** Mode de connexion choisi côté serveur (`chooseAuthMode`), lisible par les composants clients. */
export function AuthModeProvider({ mode, children }: { mode: AuthMode; children: ReactNode }) {
  return <AuthModeContext value={mode}>{children}</AuthModeContext>;
}

export function useAuthMode(): AuthMode {
  return useContext(AuthModeContext);
}
