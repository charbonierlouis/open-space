"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * Ce que l'organisation sait de la connexion de Claude sur l'ordinateur (#216), sans rien connaître
 * du contexte `bridge-connection` : `src/app` remplit cette structure et la fournit aux fenêtres.
 */
export interface ClaudeLoginAccess {
  /** Claude est connecté (dernier contrôle) : « Renvoyer le message » s'active. */
  readonly connected: boolean;
  /** Le bridge sait ouvrir la connexion (protocole v25) : sinon, instruction texte. */
  readonly canStart: boolean;
  /** Une connexion est déjà en cours : le bouton est désactivé. */
  readonly busy: boolean;
  /** Pourquoi le dernier lancement n'a pas pu ouvrir de terminal ; `null` : pas d'échec en cours. */
  readonly failure: "binary_not_found" | "no_terminal" | null;
  /** « Se connecter à Claude ». */
  readonly start: () => void;
}

const ClaudeLoginAccessContext = createContext<ClaudeLoginAccess | null>(null);

export function ClaudeLoginAccessProvider({
  value,
  children,
}: {
  value: ClaudeLoginAccess;
  children?: ReactNode;
}) {
  return <ClaudeLoginAccessContext value={value}>{children}</ClaudeLoginAccessContext>;
}

/** `null` quand rien n'est branché (tests, écrans isolés) : aucune invitation n'est bloquée. */
export function useClaudeLoginAccess(): ClaudeLoginAccess | null {
  return useContext(ClaudeLoginAccessContext);
}
