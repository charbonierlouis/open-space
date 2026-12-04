import type { BrowserSessionState, Id } from "@open-space/shared/domain";
import type { BrowserJournalEntry } from "./browser-session";

// Événements de domaine du contexte « Navigateur piloté » : faits métier, sans contrainte de
// transport (les bornes d'URL, de cible et de message relèvent de l'adapter).

/** Une action du navigateur a été journalisée (ou son entrée provisoire remplacée). */
export interface BrowserActionRecorded {
  kind: "BrowserActionRecorded";
  agentId: Id;
  taskId: Id;
  entry: BrowserJournalEntry;
}

/** L'état du navigateur d'un agent a changé (ou est annoncé à une connexion qui regarde). */
export interface BrowserStateChanged {
  kind: "BrowserStateChanged";
  agentId: Id;
  /** Présent tant qu'une tâche est en cours. */
  taskId?: Id;
  state: BrowserSessionState;
  /** URL affichable de la page courante. */
  url?: string;
  /** Phrase du bridge (échec du lancement…). */
  message?: string;
}

export type BrowserEvent = BrowserActionRecorded | BrowserStateChanged;
