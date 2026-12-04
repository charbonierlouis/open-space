import type { WorkspaceEvent } from "../../domain/workspace/events";

/**
 * Canal de réponse d'UNE connexion pour la lecture d'un livrable : les événements ne vont qu'à
 * l'émetteur, et l'envoi des morceaux attend la contre-pression du transport.
 */
export interface DeliverableTransport {
  send(event: WorkspaceEvent): void;
  /** Se résout quand le transport peut recevoir le morceau suivant (tampon d'envoi vidé). */
  drained(): Promise<void>;
}
