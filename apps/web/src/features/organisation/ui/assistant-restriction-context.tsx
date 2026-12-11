"use client";

import { createContext, useContext, type ReactNode } from "react";
import { assistantRestrictsAtSource } from "./agent-permissions-view";

/**
 * Version du protocole négociée avec l'assistant (#69), telle que la fiche d'un agent la lit pour dire
 * si le refus des outils interdits se fait à la source. Sans fournisseur : version inconnue, aucune
 * alerte. La composition (`src/app`) raccorde le canal du bridge : ce contexte n'importe pas
 * `bridge-connection`.
 */
const AssistantVersionContext = createContext<number | null>(null);

export function AssistantVersionProvider({
  version,
  children,
}: {
  version: number | null;
  children: ReactNode;
}) {
  return <AssistantVersionContext value={version}>{children}</AssistantVersionContext>;
}

/** `false` : l'assistant connecté est trop ancien pour refuser lui-même ; le site refuse à sa place. */
export function useAssistantRestrictsAtSource(): boolean {
  return assistantRestrictsAtSource(useContext(AssistantVersionContext));
}

/** Version négociée avec l'assistant, `null` si inconnue (formulaire de connexion d'un connecteur, #191). */
export function useAssistantVersion(): number | null {
  return useContext(AssistantVersionContext);
}
