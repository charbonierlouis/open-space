import { displayableUrl } from "../domain/browser/displayable-url";
import type { BrowserPolicy } from "../domain/browser/browser-policy";
import type { BrowserSession } from "../domain/browser/browser-session";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { BrowserPage } from "./ports/browser-driver";

/** Navigateur d'une session d'agent : l'agrégat, sa politique et le navigateur lancé. */
export interface BrowserRuntime {
  readonly agent: AgentSession;
  readonly browser: BrowserSession;
  /** Exécutable à lancer (détecté au démarrage de la tâche). */
  readonly executable: string;
  readonly policy: BrowserPolicy;
  /** Navigateur lancé (au premier usage), `undefined` avant et après sa fermeture. */
  page?: BrowserPage;
  launching?: Promise<LaunchResult>;
  /** Agent qui attend la fin d'une prise de main (réveillés à la reprise, à l'arrêt ou à la fin). */
  handWaiters?: Set<() => void>;
  /** Actions en cours sur la page (la prise de main les attend avant de recopier l'état). */
  inFlight?: Set<Promise<unknown>>;
}

export type LaunchResult = { ok: true; page: BrowserPage } | { ok: false; message: string };

/** URL affichable de la page, repli sur la dernière connue (navigateur déjà fermé). */
export function shownUrl(runtime: BrowserRuntime): string {
  try {
    if (runtime.page) return displayableUrl(runtime.page.currentUrl());
  } catch {
    // Navigateur fermé : dernière URL connue.
  }
  return runtime.browser.url ?? "about:blank";
}
