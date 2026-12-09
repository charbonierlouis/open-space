import { BROWSER_TOOL_ID, type Id } from "@open-space/shared/domain";
import { toolLinkReport } from "../domain/tools/link-status";
import type { ToolHealth } from "./tool-health";
import { BrowserSession } from "../domain/browser/browser-session";
import type { BrowserPolicy } from "../domain/browser/browser-policy";
import { displayableUrl } from "../domain/browser/displayable-url";
import type { AgentSession } from "../domain/sessions/agent-session";
import { errorMessage } from "../domain/errors";
import type { PendingPermissionDesk } from "./pending-permission-desk";
import { shownUrl, type BrowserRuntime, type LaunchResult } from "./browser-runtime";
import type { BrowserFrameStream } from "./browser-frame-stream";
import type { BrowserDriver, BrowserPage } from "./ports/browser-driver";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";

/** Durée maximale d'attente des actions en cours avant de prendre la main (une action bloquée ne retient pas l'utilisateur). */
export const TAKEOVER_ACTION_GRACE_MS = 10_000;

export { shownUrl, type BrowserRuntime, type LaunchResult };

export interface BrowserSessionsDeps {
  driver: BrowserDriver;
  /** Flux d'images vers les connexions qui regardent. */
  frames: BrowserFrameStream;
  publisher: DomainEventPublisher;
  desk: PendingPermissionDesk;
  logger: Logger;
  scheduler: Scheduler;
  /** Panne connue des outils : l'échec du lancement du navigateur y est mémorisé (`tools.check`). */
  health: ToolHealth;
}

/**
 * Sessions de navigation en cours (une par agent ayant le navigateur dans sa tâche) : ouverture à
 * l'affectation, lancement du navigateur au premier usage, « Arrêter », fermeture à la fin de la
 * session. Publie `BrowserStateChanged` à chaque changement d'état.
 */
export class BrowserSessions {
  private readonly runtimes = new Map<Id, BrowserRuntime>();

  constructor(private readonly deps: BrowserSessionsDeps) {}

  /** Ouvre la session de navigation de la tâche ; aucun navigateur n'est lancé. */
  open(agent: AgentSession, settings: { executable: string; policy: BrowserPolicy }): void {
    this.runtimes.set(agent.agentId, {
      agent,
      browser: new BrowserSession({ agentId: agent.agentId, taskId: agent.taskId }),
      executable: settings.executable,
      policy: settings.policy,
    });
  }

  /** Navigateur de CETTE session (jamais celui d'une tâche précédente du même agent). */
  of(agent: AgentSession): BrowserRuntime | undefined {
    const runtime = this.runtimes.get(agent.agentId);
    return runtime?.agent === agent ? runtime : undefined;
  }

  forAgent(agentId: Id): BrowserRuntime | undefined {
    return this.runtimes.get(agentId);
  }

  /** Lance le navigateur au premier usage ; les appels simultanés partagent le même lancement. */
  ensurePage(runtime: BrowserRuntime): Promise<LaunchResult> {
    if (runtime.page) return Promise.resolve({ ok: true, page: runtime.page });
    runtime.launching ??= this.launch(runtime).finally(() => {
      runtime.launching = undefined;
    });
    return runtime.launching;
  }

  private async launch(runtime: BrowserRuntime): Promise<LaunchResult> {
    const { driver, logger } = this.deps;
    const { browser } = runtime;
    if (!browser.beginLaunch()) {
      return { ok: false, message: "Le navigateur n'est plus disponible dans cette session." };
    }
    this.announce(runtime, "starting");
    let page: BrowserPage;
    try {
      page = await driver.launch({
        executable: runtime.executable,
        ...(runtime.policy.allowedDomains ? { allowedDomains: runtime.policy.allowedDomains } : {}),
      });
    } catch (err) {
      // La cause (chemin, sortie du navigateur) reste dans le journal local, jamais diffusée.
      logger.error(`navigateur : lancement impossible (${errorMessage(err)})`, err);
      browser.launchFailed();
      this.deps.health.set(BROWSER_TOOL_ID, "unreachable");
      this.deps.publisher.publish({
        kind: "ToolStatusChanged",
        report: toolLinkReport(
          BROWSER_TOOL_ID,
          "unreachable",
          "le navigateur n'a pas pu démarrer sur cet ordinateur",
        ),
      });
      if (browser.state === "idle" && !browser.ended) {
        this.announce(runtime, "idle", "Le navigateur n'a pas pu démarrer");
      }
      return { ok: false, message: "Le navigateur n'a pas pu démarrer sur cet ordinateur." };
    }
    // Arrêt ou fin de tâche pendant le lancement : le navigateur tout juste lancé est refermé.
    if (!browser.markActive(displayableUrl(page.currentUrl()))) {
      await this.closeQuietly(page);
      return { ok: false, message: "Le navigateur a été arrêté." };
    }
    runtime.page = page;
    page.onClosed(() => this.lost(runtime, page));
    if (this.deps.health.get(BROWSER_TOOL_ID) !== undefined) {
      this.deps.health.clear(BROWSER_TOOL_ID);
      this.deps.publisher.publish({
        kind: "ToolStatusChanged",
        report: toolLinkReport(BROWSER_TOOL_ID, "linked"),
      });
    }
    this.announce(runtime, "active");
    void this.deps.frames.refresh(runtime);
    return { ok: true, page };
  }

  /**
   * « Arrêter » : ferme le navigateur, annule les demandes d'accord du navigateur en attente ; l'état
   * reste `stopped` jusqu'à la fin de la tâche. `false` si l'agent n'a pas de navigateur.
   */
  async stop(agentId: Id): Promise<boolean> {
    const runtime = this.runtimes.get(agentId);
    if (!runtime || runtime.browser.ended) return false;
    if (!runtime.browser.stop()) return true;
    // Seules les demandes du navigateur : celles des autres outils de l'agent restent posées.
    for (const requestId of runtime.browser.pendingRequests()) {
      this.deps.desk.get(requestId)?.settle("cancelled");
    }
    this.announce(runtime, "stopped", "Arrêté par l'utilisateur");
    this.releaseWaiters(runtime);
    await this.closePage(runtime);
    return true;
  }

  /** Les connexions qui regardent ont changé : la capture démarre, s'arrête, ou envoie une image. */
  watchersChanged(agentId: Id, newWatcher?: string): void {
    const runtime = this.runtimes.get(agentId);
    if (runtime) void this.deps.frames.refresh(runtime, newWatcher);
  }

  /** Une connexion ne regarde plus : sa cadence est oubliée, la capture s'arrête si personne d'autre ne regarde. */
  watcherLeft(agentId: Id, watcherId: string): void {
    const runtime = this.runtimes.get(agentId);
    if (!runtime) return;
    this.deps.frames.forget(runtime, watcherId);
    void this.deps.frames.refresh(runtime);
  }

  /** Suit une action en cours sur la page : la prise de main l'attend (délai borné). */
  trackAction<T>(runtime: BrowserRuntime, action: Promise<T>): Promise<T> {
    const inFlight = (runtime.inFlight ??= new Set());
    inFlight.add(action);
    const done = () => inFlight.delete(action);
    action.then(done, done);
    return action;
  }

  /** La main est-elle toujours prise (ni arrêt, ni fin de tâche depuis) ? */
  private holdsHand(runtime: BrowserRuntime): boolean {
    return runtime.browser.state === "taken_over" && !runtime.browser.ended;
  }

  /** Attend les actions en cours, au plus `TAKEOVER_ACTION_GRACE_MS`. */
  private async awaitActions(runtime: BrowserRuntime): Promise<void> {
    const pending = [...(runtime.inFlight ?? [])];
    if (pending.length === 0) return;
    let cancel = () => {};
    const timeout = new Promise<void>((resolve) => {
      cancel = this.deps.scheduler.schedule(TAKEOVER_ACTION_GRACE_MS, resolve);
    });
    await Promise.race([Promise.allSettled(pending), timeout]);
    cancel();
  }

  /**
   * « Prendre la main » : l'agent est mis en pause (ses nouvelles actions attendent, celles en cours
   * sont attendues, au plus `TAKEOVER_ACTION_GRACE_MS`), l'état de la page (cookies, stockage, URL)
   * est rouvert dans une fenêtre VISIBLE, puis le navigateur invisible est fermé (`taken_over`). Si
   * la fenêtre ne s'ouvre pas, l'agent garde son navigateur. L'agent reprendra dans la fenêtre
   * visible : plus simple et plus sûr que de rouvrir un navigateur invisible (la page vue par
   * l'utilisateur est exactement celle de l'agent). Pendant la prise de main, l'utilisateur est aux
   * commandes : les règles de navigation de l'agent ne le gênent pas.
   * Chaque attente est suivie d'une revérification : un arrêt ou une fin de tâche entre-temps ferme
   * tout ce qui a été ouvert et rien n'est annoncé.
   */
  async takeOver(agentId: Id): Promise<"ok" | "not_active" | "already_taken_over" | "failed"> {
    const runtime = this.runtimes.get(agentId);
    if (runtime?.browser.state === "taken_over" && !runtime.browser.ended) {
      return "already_taken_over";
    }
    const hidden = runtime?.page;
    if (!runtime || !hidden || !runtime.browser.takeOver()) return "not_active";
    const { browser } = runtime;
    await this.awaitActions(runtime);
    if (!this.holdsHand(runtime)) return "not_active";
    // Le flux d'images du navigateur invisible s'arrête (l'état n'est plus `active`).
    await this.deps.frames.refresh(runtime);
    if (!this.holdsHand(runtime)) return "not_active";
    let visible: BrowserPage;
    try {
      const state = await hidden.saveState();
      visible = await this.deps.driver.launch({
        executable: runtime.executable,
        ...(runtime.policy.allowedDomains ? { allowedDomains: runtime.policy.allowedDomains } : {}),
        visible: true,
        restore: state,
      });
    } catch (err) {
      // La cause (affichage absent, chemin…) reste dans le journal local, jamais diffusée.
      this.deps.logger.error(`navigateur : prise de main impossible (${errorMessage(err)})`, err);
      if (browser.resume()) {
        this.releaseWaiters(runtime);
        // L'agent garde son navigateur : le flux d'images repart s'il y a des spectateurs.
        void this.deps.frames.refresh(runtime);
      }
      return "failed";
    }
    // Arrêt ou fin de tâche pendant l'ouverture : la fenêtre toute neuve est refermée.
    if (!this.holdsHand(runtime)) {
      await this.closeQuietly(visible);
      return "not_active";
    }
    // Installée aussitôt (aucune attente entre le contrôle et ici) : un arrêt ou une fin de tâche
    // ferment désormais la fenêtre visible, jamais une fenêtre orpheline.
    runtime.page = visible;
    visible.setUserInControl(true);
    visible.onClosed(() => this.lost(runtime, visible));
    await this.closeQuietly(hidden);
    if (!this.holdsHand(runtime)) return "not_active";
    this.announce(runtime, "taken_over", "Prise de main : fenêtre ouverte sur l'ordinateur");
    return "ok";
  }

  /** « Rendre la main » : l'agent reprend dans la fenêtre visible (la page a pu changer). */
  resume(agentId: Id): "ok" | "not_taken_over" {
    const runtime = this.runtimes.get(agentId);
    if (!runtime || !runtime.browser.resume()) return "not_taken_over";
    // Les règles de l'agent reviennent ; les hôtes visités par l'utilisateur ne sont pas approuvés.
    runtime.page?.setUserInControl(false);
    runtime.browser.navigatedTo(shownUrl(runtime));
    this.announce(runtime, "active");
    this.releaseWaiters(runtime);
    void this.deps.frames.refresh(runtime);
    return "ok";
  }

  /** Attend la fin d'une prise de main (reprise, arrêt, fin de tâche ou abandon de l'appel). */
  awaitHand(runtime: BrowserRuntime, signal: AbortSignal): Promise<void> {
    if (runtime.browser.state !== "taken_over" || signal.aborted) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const waiters = (runtime.handWaiters ??= new Set());
      const wake = () => {
        waiters.delete(wake);
        signal.removeEventListener("abort", wake);
        resolve();
      };
      waiters.add(wake);
      signal.addEventListener("abort", wake, { once: true });
    });
  }

  private releaseWaiters(runtime: BrowserRuntime): void {
    for (const wake of [...(runtime.handWaiters ?? [])]) wake();
  }

  /** Fin de la session de l'agent : navigateur fermé, état `idle` annoncé (s'il y avait quelque chose à clore). */
  end(agent: AgentSession): void {
    const runtime = this.of(agent);
    if (!runtime) return;
    this.runtimes.delete(agent.agentId);
    const previous = runtime.browser.end();
    if (previous !== "idle") this.announce(runtime, "idle");
    this.releaseWaiters(runtime);
    void this.closePage(runtime);
  }

  /** Le navigateur a disparu de lui-même : état `idle`, la prochaine action le relance. */
  private lost(runtime: BrowserRuntime, page: BrowserPage): void {
    if (runtime.page !== page) return;
    runtime.page = undefined;
    // Le processus du navigateur est fermé aussi (une page fermée seule le laisserait tourner).
    void this.closeQuietly(page);
    // Fenêtre visible fermée par l'utilisateur : vaut « Arrêter ».
    if (runtime.browser.state === "taken_over") {
      void this.stop(runtime.browser.agentId).catch(() => {});
      return;
    }
    if (runtime.browser.connectionLost()) {
      this.announce(
        runtime,
        "idle",
        "Le navigateur s'est fermé : il sera relancé à la prochaine action",
      );
    }
  }

  private announce(
    runtime: BrowserRuntime,
    state: "starting" | "active" | "taken_over" | "stopped" | "idle",
    message?: string,
  ): void {
    const { browser } = runtime;
    this.deps.publisher.publish({
      kind: "BrowserStateChanged",
      agentId: browser.agentId,
      taskId: browser.taskId,
      state,
      ...((state === "active" || state === "taken_over") && browser.url
        ? { url: browser.url }
        : {}),
      ...(message ? { message } : {}),
    });
  }

  private async closePage(runtime: BrowserRuntime): Promise<void> {
    // Lu au dernier moment : une fenêtre visible installée entre-temps est celle qu'on ferme.
    const { page } = runtime;
    runtime.page = undefined;
    // La capture s'arrête avec la page ; sans attendre : un arrêt de flux lent ne retient pas la fermeture.
    void this.deps.frames.refresh(runtime);
    if (page) await this.closeQuietly(page);
  }

  private async closeQuietly(page: BrowserPage): Promise<void> {
    try {
      await page.close();
    } catch (err) {
      this.deps.logger.error(`navigateur : fermeture en erreur (${errorMessage(err)})`, err);
    }
  }
}
