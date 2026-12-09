import type { Id } from "@open-space/shared/domain";
import type { BrowserSessions } from "./browser-sessions";

/**
 * « Prendre la main » (`browser.takeover`) : le navigateur de l'agent s'ouvre dans une fenêtre visible
 * sur l'ordinateur et l'agent attend. `not_active` : pas de navigateur actif ; `already_taken_over` : la main est déjà prise ; `failed` : la fenêtre
 * n'a pas pu s'ouvrir (l'agent garde son navigateur).
 */
export class TakeOverBrowser {
  constructor(private readonly sessions: BrowserSessions) {}

  execute(agentId: Id): Promise<"ok" | "not_active" | "already_taken_over" | "failed"> {
    return this.sessions.takeOver(agentId);
  }
}

/** « Rendre la main » (`browser.resume`) : l'agent reprend dans la fenêtre visible. */
export class ResumeBrowser {
  constructor(private readonly sessions: BrowserSessions) {}

  execute(agentId: Id): "ok" | "not_taken_over" {
    return this.sessions.resume(agentId);
  }
}
