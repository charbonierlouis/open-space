import { BROWSER_AGENT_TOOLS, type BrowserSensitiveReason } from "@open-space/shared/domain";
import {
  classifyBrowserAction,
  sensitiveHandling,
  type BrowserActionRequest,
} from "../domain/browser/classify-browser-action";
import type { BrowserJournalEntry } from "../domain/browser/browser-session";
import { describeElement, permissionReasonText, refusalMessage } from "../domain/browser/describe";
import { displayableUrl } from "../domain/browser/displayable-url";
import { sameFacts, type ElementFacts } from "../domain/browser/element-facts";
import {
  browserToolName,
  parseBrowserToolInput,
  type BrowserToolCall,
} from "../domain/browser/tool-input";
import { neutralizeControlCharacters } from "../domain/text/neutralize";
import type { AgentSession } from "../domain/sessions/agent-session";
import { shownUrl, type BrowserRuntime, type BrowserSessions } from "./browser-sessions";
import type { BrowserPage } from "./ports/browser-driver";
import type { BrowserToolResult, ToolCall } from "./ports/agent-session-launcher";
import type { Clock } from "./ports/clock";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { RequestPermission } from "./request-permission";

/** Taille maximale de l'arbre d'accessibilité renvoyé à l'agent (le reste est coupé, signalé). */
export const MAX_SNAPSHOT_LENGTH = 30_000;
/** Taille maximale (base64) d'une capture renvoyée à l'agent. */
export const MAX_SCREENSHOT_LENGTH = 1_500_000;

const UNAVAILABLE: BrowserToolResult = {
  ok: false,
  message: "Le navigateur n'est pas disponible dans cette session : ne l'utilise pas.",
};
const STOPPED_MESSAGE =
  "Le navigateur a été arrêté par l'utilisateur (ou la tâche est terminée) : n'utilise plus ses outils.";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Première ligne d'une erreur technique, neutralisée et bornée (rendue à l'agent). */
function firstLine(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return neutralizeControlCharacters(text.split("\n")[0] ?? "").slice(0, 300);
}

/**
 * Exécute un outil du navigateur pour l'agent. Le gestionnaire classe l'action AU MOMENT d'agir, à
 * partir des faits de l'élément visé : ordinaire (exécutée), sensible à accord (`permission.request`
 * par le bureau de permissions existant, faits revérifiés après l'accord) ou refusée (l'utilisateur
 * doit prendre la main). Chaque appel produit une entrée de journal ; la valeur saisie n'y figure
 * jamais (seulement sa longueur).
 */
export class RunBrowserTool {
  constructor(
    private readonly deps: {
      sessions: BrowserSessions;
      requestPermission: RequestPermission;
      publisher: DomainEventPublisher;
      clock: Clock;
    },
  ) {}

  async execute(
    agent: AgentSession,
    raw: ToolCall,
    signal: AbortSignal,
  ): Promise<BrowserToolResult> {
    const runtime = this.deps.sessions.of(agent);
    if (!runtime || runtime.browser.ended) return UNAVAILABLE;
    const tool = BROWSER_AGENT_TOOLS.find((name) => name === raw.tool);
    if (tool === undefined) {
      return { ok: false, message: "Outil du navigateur inconnu." };
    }
    const parsed = parseBrowserToolInput(tool, raw.input);
    if (!parsed.ok) return { ok: false, message: parsed.message };
    return new BrowserAction(this.deps, runtime, parsed.call, raw.input, signal).run();
  }
}

/** Une action du navigateur, de la classification à l'entrée finale du journal. */
class BrowserAction {
  private readonly actionId: string;
  /** Identifiant de l'appel pour la demande d'accord : unique par agent, tâche et action. */
  private readonly toolUseId: string;
  /** Un envoi de formulaire a été approuvé : il est ouvert pour la seule action qui suit. */
  private submissionApproved = false;
  private page: BrowserPage | undefined;
  private target: string | undefined;
  private sensitive: BrowserSensitiveReason | undefined;
  private requestId: string | undefined;
  /** Longueur de la saisie (`type`) : la valeur n'est jamais retenue. */
  private typedLength: number | undefined;
  /** URL affichable de la destination (navigation) ; sinon la page courante. */
  private destination: string | undefined;

  constructor(
    private readonly deps: {
      sessions: BrowserSessions;
      requestPermission: RequestPermission;
      publisher: DomainEventPublisher;
      clock: Clock;
    },
    private readonly runtime: BrowserRuntime,
    private readonly call: BrowserToolCall,
    private readonly rawInput: unknown,
    private readonly signal: AbortSignal,
  ) {
    this.actionId = runtime.browser.nextActionId();
    // Écart assumé avec la conception (corrélation avec le `tool_use` du SDK via PreToolUse) : le
    // serveur MCP ne reçoit pas l'identifiant du bloc `tool_use`, on forge donc un identifiant
    // propre au bridge, unique entre agents et tâches (`act-N` seul se répétait d'un agent à l'autre).
    this.toolUseId = `browser-${runtime.browser.agentId}-${runtime.browser.taskId}-${this.actionId}`;
    if (call.tool === "navigate") this.destination = displayableUrl(call.url);
  }

  async run(): Promise<BrowserToolResult> {
    const { browser } = this.runtime;
    try {
      // Prise de main : l'agent attend la reprise (ou l'arrêt) avant de toucher à la page.
      await this.deps.sessions.awaitHand(this.runtime, this.signal);
      if (browser.state === "stopped" || browser.ended) return this.stopped();
      // Suivie : la prise de main attend la fin de l'action avant de recopier l'état de la page.
      return await this.deps.sessions.trackAction(this.runtime, this.runOnPage());
    } catch (err) {
      return await this.failed(err);
    }
  }

  private async runOnPage(): Promise<BrowserToolResult> {
    try {
      const launched = await this.deps.sessions.ensurePage(this.runtime);
      if (!launched.ok) {
        this.record("failed", launched.message);
        return { ok: false, message: launched.message };
      }
      this.page = launched.page;
      return await this.perform(launched.page);
    } catch (err) {
      return await this.failed(err);
    }
  }

  private async perform(page: BrowserPage): Promise<BrowserToolResult> {
    const { call } = this;
    let facts: ElementFacts | undefined;
    if (call.tool === "click" || call.tool === "type") {
      facts = await page.inspect(call.ref);
      if (facts === undefined) {
        this.record("failed", "élément introuvable");
        return {
          ok: false,
          message: `Élément introuvable pour la référence « ${call.ref} » : fais un nouveau snapshot.`,
        };
      }
      this.target = describeElement(facts);
    }
    const reason = classifyBrowserAction(this.requestOf(facts), this.runtime.policy);
    if (reason !== undefined) {
      this.sensitive = reason;
      if (sensitiveHandling(reason) === "refuse") {
        const message = refusalMessage(reason);
        this.record("refused", message);
        return { ok: false, message };
      }
      const refused = await this.askUser(page, reason, facts);
      if (refused) return refused;
    }
    const act = await this.act(page);
    return this.withNotices(act);
  }

  /** Avis du navigateur (téléchargement annulé, navigation bloquée…) ajoutés au résultat. */
  private withNotices(result: BrowserToolResult): BrowserToolResult {
    const notices = (this.page?.takeNotices() ?? []).map((n) => neutralizeControlCharacters(n));
    if (notices.length === 0) return result;
    const note = `[Avis du navigateur : ${notices.join(" ")}]`;
    return result.ok
      ? { ...result, text: `${result.text}\n${note}` }
      : { ...result, message: `${result.message} ${note}` };
  }

  private requestOf(facts: ElementFacts | undefined): BrowserActionRequest {
    const { call } = this;
    switch (call.tool) {
      case "navigate":
        return { kind: "navigate", url: call.url };
      case "click":
        return { kind: "click", element: facts! };
      case "type":
        return { kind: "type", element: facts!, submit: call.submit };
      case "snapshot":
      case "screenshot":
        return { kind: call.tool };
    }
  }

  /**
   * Demande l'accord de l'utilisateur ; renvoie le résultat à rendre à l'agent si l'action ne peut
   * pas continuer (refus, délai, arrêt, page changée), `undefined` si elle peut.
   */
  private async askUser(
    page: BrowserPage,
    reason: BrowserSensitiveReason,
    facts: ElementFacts | undefined,
  ): Promise<BrowserToolResult | undefined> {
    const { requestPermission } = this.deps;
    const { browser } = this.runtime;
    const urlBefore = page.currentUrl();
    const verdict = await requestPermission.execute(
      this.runtime.agent,
      {
        tool: browserToolName(this.call.tool),
        // L'entrée de l'outil est intégrale : l'utilisateur voit ce qu'il approuve.
        // + l'élément OBSERVÉ dans la page (la description de l'agent n'est pas fiable).
        input: {
          ...(isRecord(this.rawInput) ? this.rawInput : {}),
          ...(facts === undefined ? {} : { observed: describeElement(facts) }),
        },
        toolUseId: this.toolUseId,
        decisionReason: permissionReasonText(
          reason,
          this.destination ?? shownUrl(this.runtime),
          facts,
        ),
      },
      this.signal,
      (requestId) => {
        this.requestId = requestId;
        browser.addPendingRequest(requestId);
        this.record("awaiting_permission");
      },
    );
    if (this.requestId !== undefined) browser.removePendingRequest(this.requestId);
    if (browser.state === "stopped" || browser.ended) return this.stopped();
    if (verdict.behavior === "deny") {
      this.record("denied", "refusée par l'utilisateur");
      return { ok: false, message: verdict.message };
    }
    // La page a pu changer pendant l'attente : ce que l'utilisateur a approuvé n'est plus ce qui est visé.
    if (facts !== undefined && (this.call.tool === "click" || this.call.tool === "type")) {
      const again = await page.inspect(this.call.ref);
      if (again === undefined || !sameFacts(again, facts) || page.currentUrl() !== urlBefore) {
        const message = "La page a changé pendant l'attente : action annulée par sécurité.";
        this.record("refused", message);
        return { ok: false, message: `${message} Fais un nouveau snapshot puis réessaie.` };
      }
      if (reason === "domain_not_allowed" && facts.href) page.allowNavigationTo(facts.href);
    }
    // Un envoi approuvé n'est valable que pour l'action qui suit.
    this.submissionApproved = reason === "form_submit" || reason === "purchase";
    return undefined;
  }

  private async act(page: BrowserPage): Promise<BrowserToolResult> {
    const { call } = this;
    const { browser } = this.runtime;
    let result: BrowserToolResult = { ok: true, text: "Fait." };
    switch (call.tool) {
      case "navigate":
        await page.navigate(call.url);
        this.destination = displayableUrl(page.currentUrl());
        result = { ok: true, text: `Page ouverte : ${this.destination}` };
        break;
      case "click":
        if (this.submissionApproved) page.allowNextSubmission();
        await page.click(call.ref);
        break;
      case "type": {
        // Certains champs deviennent des mots de passe au focus : le type est revérifié juste avant la saisie.
        await page.focus(call.ref);
        const focused = await page.inspect(call.ref);
        const reason =
          focused === undefined
            ? undefined
            : classifyBrowserAction(
                { kind: "type", element: focused, submit: false },
                this.runtime.policy,
              );
        if (
          focused === undefined ||
          (reason !== undefined && sensitiveHandling(reason) === "refuse")
        ) {
          const refused = reason ?? "password_field";
          if (focused !== undefined) {
            this.sensitive = refused;
            this.target = describeElement(focused);
          }
          const message = focused === undefined ? "élément introuvable" : refusalMessage(refused);
          this.record(focused === undefined ? "failed" : "refused", message);
          return { ok: false, message };
        }
        if (this.submissionApproved) page.allowNextSubmission();
        await page.type(call.ref, call.text, call.submit);
        // Seule la longueur est retenue, et seulement une fois la saisie faite.
        this.typedLength = call.text.length;
        break;
      }
      case "snapshot": {
        const text = await page.snapshot();
        result = {
          ok: true,
          text:
            text.length > MAX_SNAPSHOT_LENGTH
              ? `${text.slice(0, MAX_SNAPSHOT_LENGTH)}\n[… snapshot tronqué à ${MAX_SNAPSHOT_LENGTH} caractères : vise un élément plus précis …]`
              : text,
        };
        break;
      }
      case "screenshot": {
        const image = await page.screenshot();
        if (image.data.length > MAX_SCREENSHOT_LENGTH) {
          this.record("failed", "capture trop volumineuse");
          return { ok: false, message: "La capture est trop volumineuse pour être renvoyée." };
        }
        result = { ok: true, text: "Capture de la page.", image };
        break;
      }
    }
    // Arrêt survenu pendant l'action : le navigateur est fermé, l'action ne compte pas comme faite.
    if (browser.state === "stopped" || browser.ended) return this.stopped();
    browser.navigatedTo(shownUrl(this.runtime));
    this.record("done");
    return result;
  }

  private stopped(): BrowserToolResult {
    this.record("stopped", "Interrompue : le navigateur a été arrêté.");
    return { ok: false, message: STOPPED_MESSAGE };
  }

  /** Arrêté ou terminé (relu à chaque appel : l'état change pendant les attentes). */
  private isOver(): boolean {
    const { browser } = this.runtime;
    return browser.state === "stopped" || browser.ended;
  }

  private async failed(err: unknown): Promise<BrowserToolResult> {
    const { browser } = this.runtime;
    if (browser.state === "stopped" || browser.ended) return this.stopped();
    if (browser.state === "taken_over") {
      // La prise de main a fermé le navigateur de l'agent en pleine action : il attend la reprise.
      this.record("failed", "interrompue par la prise de main");
      await this.deps.sessions.awaitHand(this.runtime, this.signal);
      if (this.isOver()) return this.stopped();
      return {
        ok: false,
        message:
          "L'utilisateur a pris la main pendant l'action : elle a été interrompue. Fais un nouveau snapshot avant de continuer.",
      };
    }
    const timeout = /timeout/i.test(err instanceof Error ? err.message : "");
    // Le message du journal est celui du bridge : jamais le texte d'une page ou d'une trace.
    this.record("failed", timeout ? "délai dépassé" : "l'action a échoué");
    return this.withNotices({ ok: false, message: `Échec de l'action : ${firstLine(err)}` });
  }

  /** Journalise (ou remplace l'entrée provisoire de même `actionId`) et diffuse. */
  private record(outcome: BrowserJournalEntry["outcome"], message?: string): void {
    const { browser } = this.runtime;
    const entry: BrowserJournalEntry = {
      actionId: this.actionId,
      kind: this.call.tool,
      ...(this.target === undefined ? {} : { target: this.target }),
      url: this.destination ?? shownUrl(this.runtime),
      outcome,
      ...(this.sensitive === undefined ? {} : { sensitive: this.sensitive }),
      ...(this.typedLength === undefined ? {} : { typedLength: this.typedLength }),
      ...(this.requestId === undefined ? {} : { requestId: this.requestId }),
      ...(message === undefined ? {} : { message }),
      timestamp: this.deps.clock.now(),
    };
    browser.record(entry);
    this.deps.publisher.publish({
      kind: "BrowserActionRecorded",
      agentId: browser.agentId,
      taskId: browser.taskId,
      entry,
    });
  }
}
