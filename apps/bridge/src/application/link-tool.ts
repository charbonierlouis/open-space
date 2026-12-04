import { credentialKey, type Credential } from "../domain/tools/credential";
import type { ResolvedTool } from "../domain/tools/fingerprint";
import { describeLinkRequest, type LinkPrompt } from "../domain/tools/link-prompt";
import { toolLinkReport } from "../domain/tools/link-status";
import type { ToolRef } from "../domain/tools/tool-ref";
import type { CredentialStore } from "./ports/credential-store";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { LinkDecision, LocalConsent } from "./ports/local-consent";
import type { Logger } from "./ports/logger";
import type { ToolApprovalRegistry } from "./ports/tool-approval-registry";
import type { ToolHealth } from "./tool-health";
import type { ToolInspector } from "./tool-inspector";

/** Demandes de liaison en attente d'une réponse locale (celle qui est affichée comprise). */
export const MAX_PENDING_LINKS = 5;

export interface LinkToolDeps {
  inspector: ToolInspector;
  registry: ToolApprovalRegistry;
  credentials: CredentialStore;
  consent: LocalConsent;
  publisher: DomainEventPublisher;
  logger: Logger;
  health: ToolHealth;
}

interface PendingLink {
  key: string;
  toolId: string;
  fingerprint: string;
  /** Nom et origine, pour reconstruire la demande à l'affichage. */
  name: string;
  origin: string;
  target: ResolvedTool;
  /** Quelle forme d'identifiant l'outil accepte (une commande : variables ; un distant : en-têtes). */
  credentialKind: Credential["kind"] | "none";
}

/**
 * Demande de liaison d'un outil (`tool.link`) : la page DEMANDE, seul l'utilisateur ACCORDE, dans le
 * terminal du bridge. Une demande à la fois, doublons fusionnés, file bornée, refus par défaut.
 * Rien n'est autorisé ni rangé sans une réponse locale ; aucun secret n'est publié ni journalisé.
 */
export class LinkTool {
  private readonly queue: PendingLink[] = [];
  private draining = false;
  private readonly controller = new AbortController();

  constructor(private readonly deps: LinkToolDeps) {}

  /** `origin` : origine (déjà vérifiée) de la page qui demande, affichée dans la demande locale. */
  execute(ref: ToolRef, origin: string): void {
    const { inspector, consent, publisher, health } = this.deps;
    const inspection = inspector.inspect(ref);
    if (inspection.outcome === "unusable") {
      publisher.publish({ kind: "ToolStatusChanged", report: inspection.report });
      return;
    }
    const { tool, fingerprint, key } = inspection;
    const status = inspection.report.status;
    // Relié et sans panne d'identifiant connue : rien à faire. Clé refusée (`expired`) ou serveur qui
    // exige une clé qu'on n'a pas (`unlinked`) : « relier de nouveau » redemande.
    const credentialProblem = health.get(key);
    if (
      status === "linked" &&
      credentialProblem !== "expired" &&
      credentialProblem !== "unlinked"
    ) {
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
      awaiting("confirmez dans le terminal du bridge");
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
      key,
      toolId: tool.id,
      fingerprint,
      name: tool.name,
      origin,
      target: inspection.resolved,
      credentialKind: tool.kind === "stdio" ? "env" : tool.kind === "remote" ? "headers" : "none",
    });
    awaiting("confirmez dans le terminal du bridge");
    void this.drain();
  }

  /** Une demande de liaison pour cette référence exacte attend-elle la réponse locale ? */
  isAwaiting(toolId: string, fingerprint: string): boolean {
    return this.queue.some((p) => p.toolId === toolId && p.fingerprint === fingerprint);
  }

  /** Arrêt du bridge : la demande affichée et celles en file sont refusées. */
  abort(): void {
    this.controller.abort();
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length > 0) {
        const pending = this.queue[0]!;
        const report = await this.decide(pending);
        this.queue.shift();
        this.deps.publisher.publish({ kind: "ToolStatusChanged", report });
      }
    } finally {
      this.draining = false;
    }
  }

  private async decide(pending: PendingLink) {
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
      return refused("la demande n'a pas pu être traitée dans le terminal");
    }
    if (!decision.approved) {
      return decision.reason === "timeout"
        ? refused("délai dépassé : relancez la liaison")
        : refused("liaison refusée sur l'ordinateur");
    }
    if (!this.credentialMatches(pending, decision.credential)) {
      return refused("identifiant incompatible avec cet outil : liaison refusée");
    }
    try {
      this.store(pending, decision.credential);
    } catch (err) {
      // Le message d'une erreur d'écriture ne doit jamais contenir de secret : le journal reçoit
      // seulement son type.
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
  private buildPrompt(pending: PendingLink): LinkPrompt {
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

  private credentialMatches(pending: PendingLink, credential: Credential | undefined): boolean {
    if (credential === undefined) return true;
    return pending.credentialKind === credential.kind;
  }

  /** Identifiant d'abord, autorisation ensuite : une panne d'écriture ne laisse pas d'accord sans clé. */
  private store(pending: PendingLink, credential: Credential | undefined): void {
    const { credentials, registry, health } = this.deps;
    // Lu au moment de l'enregistrement : l'autorisation remplacée est celle d'alors.
    const previous = registry.approvedFingerprint(pending.toolId);
    if (credential === undefined) credentials.delete(pending.key);
    else credentials.set(pending.key, credential);
    registry.approve(pending.toolId, pending.fingerprint);
    // L'ancienne référence n'hérite de rien, et ne laisse pas sa clé derrière elle.
    if (previous !== undefined && previous !== pending.fingerprint) {
      credentials.delete(credentialKey(pending.toolId, previous));
    }
    health.clear(pending.key);
  }
}
