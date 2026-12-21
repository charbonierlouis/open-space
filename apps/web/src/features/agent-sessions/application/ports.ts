import type { SessionCommand } from "../domain/session-commands";
import type { SessionEvent } from "../domain/session-events";

/** Lien vers les sessions des agents (le bridge, derrière une couche anti-corruption). */
export interface SessionLink {
  /** Écoute les événements des sessions ; `unlinked` signale la perte du lien. */
  subscribe(listener: (event: SessionEvent) => void): () => void;
  /** Envoie une commande ; `false` si l'ordinateur n'est pas relié (rien n'est parti). */
  send(command: SessionCommand): boolean;
}

/** Instant courant en ms epoch. */
export interface Clock {
  now(): number;
}

/** L'outil est-il interdit à cet agent (#69) ? Règle fournie par la composition (contexte Organisation). */
export type ToolForbiddenCheck = (agentId: string, tool: string) => boolean;

/** L'appel de cet outil est-il accordé automatiquement (connecteur autorisé, #298) ? Règle fournie par la composition. */
export type ToolAutoAllowedCheck = (tool: string) => boolean;
