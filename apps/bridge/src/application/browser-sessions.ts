import { BROWSER_TOOL_ID, type Id } from "@open-space/shared/domain";
import { toolLinkReport } from "../domain/tools/link-status";
import type { ToolHealth } from "./tool-health";
import { BrowserSession } from "../domain/browser/browser-session";
import type { BrowserPolicy } from "../domain/browser/browser-policy";
import { displayableUrl } from "../domain/browser/displayable-url";
import type { AgentSession } from "../domain/sessions/agent-session";
import { errorMessage } from "../domain/errors";
import type { PendingPermissionDesk } from "./pending-permission-desk";
import type { BrowserDriver, BrowserPage } from "./ports/browser-driver";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { Logger } from "./ports/logger";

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
}

export type LaunchResult = { ok: true; page: BrowserPage } | { ok: false; message: string };

export interface BrowserSessionsDeps {
  driver: BrowserDriver;
  publisher: DomainEventPublisher;
  desk: PendingPermissionDesk;
  logger: Logger;
  /** Panne connue des outils : l'échec du lancement du navigateur y est mémorisé (`tools.check`). */
  health: ToolHealth;
}

/** URL affichable de la page, repli sur la dernière connue (navigateur déjà fermé). */
export function shownUrl(runtime: BrowserRuntime): string {
  try {
    if (runtime.page) return displayableUrl(runtime.page.currentUrl());
  } catch {
    // Navigateur fermé : dernière URL connue.
  }
  return runtime.browser.url ?? "about:blank";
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
    await this.closePage(runtime);
    return true;
  }

  /** Fin de la session de l'agent : navigateur fermé, état `idle` annoncé (s'il y avait quelque chose à clore). */
  end(agent: AgentSession): void {
    const runtime = this.of(agent);
    if (!runtime) return;
    this.runtimes.delete(agent.agentId);
    const previous = runtime.browser.end();
    if (previous !== "idle") this.announce(runtime, "idle");
    void this.closePage(runtime);
  }

  /** Le navigateur a disparu de lui-même : état `idle`, la prochaine action le relance. */
  private lost(runtime: BrowserRuntime, page: BrowserPage): void {
    if (runtime.page !== page) return;
    runtime.page = undefined;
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
    state: "starting" | "active" | "stopped" | "idle",
    message?: string,
  ): void {
    const { browser } = runtime;
    this.deps.publisher.publish({
      kind: "BrowserStateChanged",
      agentId: browser.agentId,
      taskId: browser.taskId,
      state,
      ...(state === "active" && browser.url ? { url: browser.url } : {}),
      ...(message ? { message } : {}),
    });
  }

  private async closePage(runtime: BrowserRuntime): Promise<void> {
    const { page } = runtime;
    runtime.page = undefined;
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
