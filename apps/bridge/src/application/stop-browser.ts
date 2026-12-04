import type { Id } from "@open-space/shared/domain";
import type { BrowserSessions } from "./browser-sessions";

/**
 * « Arrêter » le navigateur d'un agent (`browser.stop`) : ferme le processus, interrompt l'action en
 * cours (`stopped`), annule les demandes d'accord du navigateur ; la tâche continue sans navigateur.
 */
export class StopBrowser {
  constructor(private readonly sessions: BrowserSessions) {}

  /** `false` si l'agent n'a aucun navigateur (pas de tâche, ou outil non relié). */
  execute(agentId: Id): Promise<boolean> {
    return this.sessions.stop(agentId);
  }
}
