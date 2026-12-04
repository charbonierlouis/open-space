import type { ToolLinkStatus } from "@open-space/shared/domain";

// Liaison d'un outil à l'ordinateur (#117) : « relier » un outil, c'est l'y autoriser (et, pour un
// service distant, y enregistrer une clé). Tout cela se passe sur l'ordinateur, dans le terminal du
// bridge : le web ne fait que DEMANDER la liaison et lire l'état. Aucun secret ne transite ici.

export type { ToolLinkStatus };

/** État de liaison d'un outil, tel que le bridge le rapporte (jamais un secret dans `message`). */
export interface ToolLinkReport {
  readonly toolId: string;
  readonly status: ToolLinkStatus;
  /** Phrase du bridge, à afficher telle quelle (facultative). */
  readonly message?: string;
}
