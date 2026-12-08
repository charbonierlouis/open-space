import type { VersionClock, VisibilitySignal } from "../application/watch-site-version";

export class BrowserVersionClock implements VersionClock {
  every(ms: number, task: () => void): () => void {
    const id = setInterval(task, ms);
    return () => clearInterval(id);
  }
}

/** Onglet qui redevient visible (retour sur l'onglet après un long moment). */
export class BrowserVisibility implements VisibilitySignal {
  onVisible(listener: () => void): () => void {
    const handler = () => {
      if (document.visibilityState === "visible") listener();
    };
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  }
}
