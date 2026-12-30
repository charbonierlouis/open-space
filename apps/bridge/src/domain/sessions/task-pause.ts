import { TASK_PAUSE_PROTOCOL_VERSION } from "@open-space/shared/domain";

/** La connexion négociée connaît la pause d'une tâche : sinon ses commandes sont inconnues. */
export function supportsTaskPause(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= TASK_PAUSE_PROTOCOL_VERSION;
}

/** Refus de tout outil pendant la mise en pause : le moteur peut encore agir un instant. */
export const PAUSING_DENIAL = "La tâche est mise en pause : aucune action n'est exécutée.";

/**
 * Consigne de reprise. L'action coupée par la pause est relancée par le modèle si rien ne l'en
 * dissuade (essai #419) : une action non répétable pourrait s'exécuter deux fois.
 */
export const RESUME_PROMPT =
  "L'utilisateur avait mis ta tâche en pause ; elle reprend maintenant. Continue là où tu en étais, sans recommencer ce qui est fait. Une action en cours au moment de la pause a pu être coupée ou exécutée en partie : vérifie son effet avant de la relancer.";
