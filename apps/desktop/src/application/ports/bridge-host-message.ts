// Messages que l'hôte du bridge (processus utilitaire) envoie à la coque. Ce n'est PAS le protocole
// web ↔ bridge (`@open-space/shared/contracts`) : c'est un échange interne, propre à la coque.

export type BridgeHostMessage =
  /** Le serveur WebSocket écoute (la coque vérifie que l'adresse est la boucle locale). */
  | { type: "listening"; host: string; port: number }
  /** Le bridge n'a pas pu démarrer ou s'est arrêté sur une erreur. */
  | { type: "failed"; message: string }
  /** Nouveau code d'appairage à afficher dans le menu. */
  | { type: "pairing-code"; code: string; expiresAt: number }
  /** Trop d'essais de code : plus aucun code n'est accepté avant `until` (ms depuis l'epoch). */
  | { type: "pairing-locked"; until: number }
  /** Nombre de pages web reliées. */
  | { type: "linked-pages"; count: number }
  /** Le SDK a refusé l'authentification : la session Claude a expiré. */
  | { type: "claude-session-expired" }
  /** Ligne de journal à consigner dans le fichier des journaux. */
  | { type: "log"; level: "info" | "error"; line: string }
  /** Arrêt propre terminé (sessions d'agents interrompues, serveur fermé). */
  | { type: "stopped" };

/** Messages que la coque envoie à l'hôte. */
export type ShellToHostMessage = { type: "stop" };
