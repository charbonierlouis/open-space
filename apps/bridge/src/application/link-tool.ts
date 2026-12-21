import { describeBrowserInstall } from "../domain/browser/install-prompt";
import type { ResolvedTool } from "../domain/tools/fingerprint";
import { describeLinkRequest, type LinkPrompt } from "../domain/tools/link-prompt";
import { toolLinkReport, type ToolLinkReport } from "../domain/tools/link-status";
import type { ToolRef } from "../domain/tools/tool-ref";
import type { ToolLinkStatus } from "@open-space/shared/domain";
import type { BrowserInstaller } from "./ports/browser-installer";
import type { BrowserLocator } from "./ports/browser-locator";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { LinkDecision, LocalConsent } from "./ports/local-consent";
import type { Logger } from "./ports/logger";
import type { ToolApprovalRegistry } from "./ports/tool-approval-registry";
import type { ToolHealth } from "./tool-health";
import { BROWSER_MISSING_MESSAGE, type ToolInspector } from "./tool-inspector";

/** Demandes de liaison en attente d'une réponse locale (celle qui est affichée comprise). */
export const MAX_PENDING_LINKS = 5;

export interface LinkToolDeps {
  inspector: ToolInspector;
  registry: ToolApprovalRegistry;
  consent: LocalConsent;
  publisher: DomainEventPublisher;
  logger: Logger;
  health: ToolHealth;
  /** Navigateur (#120) : localisation après téléchargement, et téléchargement de Chromium. */
  locator: BrowserLocator;
  installer: BrowserInstaller;
}

/** Ce que la connexion qui demande la liaison apporte en plus de la référence. */
export interface LinkToolOptions {
  /** Version du protocole négociée par la connexion (informative : le repli est le même pour toutes). */
  protocolVersion?: number;
}

/** Clé de file du navigateur : une seule demande de téléchargement à la fois. */
const BROWSER_KEY = "browser";

/** Demande de téléchargement de Chromium (outil `browser`) : ni empreinte, ni coffre. */
interface PendingBrowser {
  kind: "browser";
  key: typeof BROWSER_KEY;
  toolId: string;
  fingerprint: "";
  origin: string;
}

interface PendingTool {
  kind: "tool";
  key: string;
  toolId: string;
  fingerprint: string;
  /** Nom et origine, pour reconstruire la demande à l'affichage. */
  name: string;
  origin: string;
  target: ResolvedTool;
}

type PendingLink = PendingTool | PendingBrowser;

/**
 * Demande de liaison d'un outil (`tool.link`) : la page DEMANDE, seul l'utilisateur ACCORDE, dans le
 * terminal du bridge. Une demande à la fois, doublons fusionnés, file bornée, refus par défaut.
 * Rien n'est autorisé sans une réponse locale.
 */
export class LinkTool {
  private readonly queue: PendingLink[] = [];
  private draining = false;
  private readonly controller = new AbortController();

  constructor(private readonly deps: LinkToolDeps) {}

  /** `origin` : origine (déjà vérifiée) de la page qui demande, affichée dans la demande locale. */
  execute(ref: ToolRef, origin: string, _options: LinkToolOptions = {}): void {
    const { inspector, consent, publisher } = this.deps;
    const inspection = inspector.inspect(ref);
    if (inspection.outcome === "unusable") {
      publisher.publish({ kind: "ToolStatusChanged", report: inspection.report });
      return;
    }
    if (inspection.outcome === "browser") {
      this.requestBrowser(inspection.tool.id, inspection.report, origin);
      return;
    }
    const { tool, fingerprint, key } = inspection;
    // Déjà relié : rien à faire.
    if (inspection.report.status === "linked") {
      publisher.publish({ kind: "ToolStatusChanged", report: inspection.report });
      return;
    }
    const awaiting = (message: string) =>
      publisher.publish({
        kind: "ToolStatusChanged",
        report: toolLinkReport(tool.id, "awaiting_local_approval", message),
      });
    if (!consent.interactive) {
      awaiting("lancez le bridge dans un terminal pour relier cet outil");
      return;
    }
    if (this.queue.some((pending) => pending.key === key)) {
      awaiting("confirmez la demande sur cet ordinateur");
      return;
    }
    if (this.queue.length >= MAX_PENDING_LINKS) {
      publisher.publish({
        kind: "ToolStatusChanged",
        report: toolLinkReport(
          tool.id,
          "unlinked",
          "trop de demandes en attente : réessayez plus tard",
        ),
      });
      return;
    }
    this.queue.push({
      kind: "tool",
      key,
      toolId: tool.id,
      fingerprint,
      name: tool.name,
      origin,
      target: inspection.resolved,
    });
    awaiting("confirmez la demande sur cet ordinateur");
    this.startDrain();
  }

  /**
   * Navigateur : déjà utilisable → `linked` ; sinon demande locale de téléchargement de Chromium
   * (même file, donc une seule invite à la fois dans le terminal). Aucun téléchargement sans accord.
   */
  private requestBrowser(toolId: string, report: ToolLinkReport, origin: string): void {
    const { consent, publisher } = this.deps;
    if (report.status === "linked") {
      publisher.publish({ kind: "ToolStatusChanged", report });
      return;
    }
    const status = (st: ToolLinkStatus, message: string) =>
      publisher.publish({ kind: "ToolStatusChanged", report: toolLinkReport(toolId, st, message) });
    if (!consent.interactive) {
      status(
        "awaiting_local_approval",
        "lancez le bridge dans un terminal pour télécharger Chromium",
      );
      return;
    }
    if (this.queue.some((pending) => pending.key === BROWSER_KEY)) {
      status("awaiting_local_approval", "confirmez la demande sur cet ordinateur");
      return;
    }
    if (this.queue.length >= MAX_PENDING_LINKS) {
      status("unlinked", "trop de demandes en attente : réessayez plus tard");
      return;
    }
    this.queue.push({ kind: "browser", key: BROWSER_KEY, toolId, fingerprint: "", origin });
    status("awaiting_local_approval", "confirmez la demande sur cet ordinateur");
    this.startDrain();
  }

  /** Une demande de liaison pour cette référence exacte attend-elle la réponse locale ? */
  isAwaiting(toolId: string, fingerprint: string): boolean {
    return this.queue.some((p) => p.toolId === toolId && p.fingerprint === fingerprint);
  }

  /** Arrêt du bridge : la demande affichée et celles en file sont refusées. */
  abort(): void {
    this.controller.abort();
  }

  private startDrain(): void {
    this.drain().catch((err: unknown) => {
      this.deps.logger.error("liaison d'outil : la file a échoué", err);
    });
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length > 0) {
        const pending = this.queue[0]!;
        let report: ToolLinkReport;
        try {
          report = await this.decide(pending);
        } catch (err) {
          // Panne inattendue : la demande est refusée et la file continue.
          this.deps.logger.error("liaison d'outil : panne inattendue", err);
          report = toolLinkReport(
            pending.toolId,
            "unlinked",
            "la demande n'a pas pu être traitée sur cet ordinateur",
          );
        } finally {
          this.queue.shift();
        }
        this.deps.publisher.publish({ kind: "ToolStatusChanged", report });
      }
    } finally {
      this.draining = false;
    }
  }

  private async decide(pending: PendingLink): Promise<ToolLinkReport> {
    return pending.kind === "browser" ? this.decideBrowser(pending) : this.decideTool(pending);
  }

  /** Accord local, puis téléchargement de Chromium ; `unreachable` si le navigateur reste introuvable. */
  private async decideBrowser(pending: PendingBrowser): Promise<ToolLinkReport> {
    const { consent, installer, locator, logger, publisher } = this.deps;
    const refused = (message: string) => toolLinkReport(pending.toolId, "unlinked", message);
    const unreachable = (message: string) => toolLinkReport(pending.toolId, "unreachable", message);
    let decision: LinkDecision;
    try {
      decision = this.controller.signal.aborted
        ? { approved: false }
        : await consent.ask(
            describeBrowserInstall({ origin: pending.origin, directory: installer.directory }),
            this.controller.signal,
          );
    } catch (err) {
      logger.error("liaison du navigateur : la demande locale a échoué", err);
      return refused("la demande n'a pas pu être traitée sur cet ordinateur");
    }
    if (!decision.approved) {
      return decision.reason === "timeout"
        ? refused("délai dépassé : relancez la liaison")
        : refused("téléchargement refusé sur l'ordinateur");
    }
    publisher.publish({
      kind: "ToolStatusChanged",
      report: toolLinkReport(
        pending.toolId,
        "awaiting_local_approval",
        "téléchargement de Chromium en cours",
      ),
    });
    try {
      const result = await installer.install(this.controller.signal);
      if (!result.ok) return unreachable("le téléchargement de Chromium a échoué");
    } catch (err) {
      logger.error("liaison du navigateur : l'installation a échoué", err);
      return unreachable("le téléchargement de Chromium a échoué");
    }
    return locator.locate() === null
      ? unreachable(`téléchargement terminé, mais ${BROWSER_MISSING_MESSAGE}`)
      : toolLinkReport(pending.toolId, "linked");
  }

  private async decideTool(pending: PendingTool): Promise<ToolLinkReport> {
    const { consent, logger } = this.deps;
    const refused = (message: string) => toolLinkReport(pending.toolId, "unlinked", message);
    let decision: LinkDecision;
    try {
      decision = this.controller.signal.aborted
        ? { approved: false }
        : await consent.ask(this.buildPrompt(pending), this.controller.signal);
    } catch (err) {
      // La cause (terminal fermé…) est journalisée ; jamais dans le message diffusé.
      logger.error("liaison d'outil : la demande locale a échoué", err);
      return refused("la demande n'a pas pu être traitée sur cet ordinateur");
    }
    if (!decision.approved) {
      return decision.reason === "timeout"
        ? refused("délai dépassé : relancez la liaison")
        : refused("liaison refusée sur l'ordinateur");
    }
    try {
      this.deps.registry.approve(pending.toolId, pending.fingerprint);
      this.deps.health.clear(pending.key);
    } catch (err) {
      logger.error(
        `liaison d'outil : enregistrement impossible (${err instanceof Error ? err.name : "erreur"})`,
      );
      return refused("enregistrement local impossible : liaison annulée");
    }
    return toolLinkReport(pending.toolId, "linked");
  }

  /**
   * Demande reconstruite JUSTE avant l'affichage : une liaison accordée entre-temps (une demande
   * précédente pour le même identifiant) change ce que celle-ci remplace.
   */
  private buildPrompt(pending: PendingTool): LinkPrompt {
    const approved = this.deps.registry.approvedFingerprint(pending.toolId);
    return describeLinkRequest({
      origin: pending.origin,
      toolId: pending.toolId,
      name: pending.name,
      fingerprint: pending.fingerprint,
      changed: approved !== undefined && approved !== pending.fingerprint,
      target: pending.target,
    });
  }
}
