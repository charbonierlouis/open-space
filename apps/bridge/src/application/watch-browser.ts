import type { Id } from "@open-space/shared/domain";
import type { BrowserEvent } from "../domain/browser/events";
import type { BrowserSessions } from "./browser-sessions";
import type { BrowserAudience } from "./ports/browser-audience";

/**
 * Commence à regarder le navigateur d'un agent (`browser.watch`) : la réponse n'est adressée qu'à
 * l'émetteur (`send`) : l'état courant (`idle` sans session), puis le rejeu du journal (idempotent par
 * `actionId`). Au plus quatre agents par connexion.
 */
export class WatchBrowser {
  constructor(
    private readonly sessions: BrowserSessions,
    private readonly audience: BrowserAudience,
  ) {}

  execute(
    watcherId: string,
    agentId: Id,
    send: (event: BrowserEvent) => void,
  ): "ok" | "limit_reached" {
    const added = this.audience.watch(watcherId, agentId);
    if (added === "limit_reached") return "limit_reached";
    // Capture démarrée au premier spectateur ; la NOUVELLE connexion reçoit tout de suite une image
    // (un `browser.watch` répété ne redemande ni capture ni cadence neuve : pas de contournement des 8 i/s).
    this.sessions.watchersChanged(agentId, added === "added" ? watcherId : undefined);
    const browser = this.sessions.forAgent(agentId)?.browser;
    if (!browser) {
      send({ kind: "BrowserStateChanged", agentId, state: "idle" });
      return "ok";
    }
    send({
      kind: "BrowserStateChanged",
      agentId,
      taskId: browser.taskId,
      state: browser.state,
      ...(browser.url && browser.state !== "idle" ? { url: browser.url } : {}),
    });
    for (const entry of browser.journal()) {
      send({ kind: "BrowserActionRecorded", agentId, taskId: browser.taskId, entry });
    }
    return "ok";
  }
}

/** Cesse de regarder (`browser.unwatch`) ; sans effet si l'agent n'était pas regardé. */
export class UnwatchBrowser {
  constructor(
    private readonly audience: BrowserAudience,
    private readonly sessions: BrowserSessions,
  ) {}

  execute(watcherId: string, agentId: Id): void {
    this.audience.unwatch(watcherId, agentId);
    // Capture arrêtée dès qu'il n'y a plus de spectateur.
    this.sessions.watcherLeft(agentId, watcherId);
  }
}

/** Une connexion s'est fermée : elle cesse de regarder, la capture s'arrête si personne d'autre ne regarde. */
export class ReleaseBrowserWatcher {
  constructor(
    private readonly audience: BrowserAudience,
    private readonly sessions: BrowserSessions,
  ) {}

  execute(watcherId: string): void {
    for (const agentId of this.audience.release(watcherId)) {
      this.sessions.watcherLeft(agentId, watcherId);
    }
  }
}
