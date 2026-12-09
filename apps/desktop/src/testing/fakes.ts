// Doubles en mémoire des ports de la coque (jamais Electron, jamais un vrai processus).
import type { BridgeHostMessage } from "../application/ports/bridge-host-message";
import type { ShellSettings } from "../domain/shell-settings";
import { DEFAULT_SHELL_SETTINGS } from "../domain/shell-settings";
import type { TrayMenuEntry } from "../domain/tray-menu";
import type { AppQuitter } from "../application/ports/app-quitter";
import type { AppUpdatePreparation, AppUpdater } from "../application/ports/app-updater";
import type { BridgeLaunchConfig, BridgeProcess } from "../application/ports/bridge-process";
import type { ClaudeLogin } from "../application/ports/claude-login";
import type { FolderPicker } from "../application/ports/folder-picker";
import type { LoginItems } from "../application/ports/login-items";
import type { Logger } from "../application/ports/logger";
import type { Scheduler } from "../application/ports/scheduler";
import type { SettingsStore } from "../application/ports/settings-store";
import type { SingleInstance } from "../application/ports/single-instance";
import type { LinkCodeSource } from "../application/open-open-space";
import type { LinkCodeOutcome } from "../application/bridge-supervisor";
import type {
  ConsentAnswer,
  ConsentPresenter,
  ConsentPrompt,
} from "../application/ports/consent-presenter";
import type { Notifier } from "../application/ports/notifier";
import type { SystemOpener } from "../application/ports/system-opener";
import type { TrayView } from "../application/ports/tray-view";

export class FakeBridgeProcess implements BridgeProcess {
  readonly launches: BridgeLaunchConfig[] = [];
  stopRequests = 0;
  /** `requestId` des demandes de code de lien reçues. */
  readonly linkCodeRequests: number[] = [];
  kills = 0;
  /** Faux : l'hôte quitte de lui-même après `requestStop()` (arrêt propre). */
  exitOnStop = true;
  /** Faux : le processus ne quitte pas aussitôt après `kill()` (la sortie arrive plus tard). */
  exitOnKill = true;
  launchError: Error | null = null;
  private running = false;
  private readonly messageListeners: Array<(message: BridgeHostMessage) => void> = [];
  private readonly exitListeners: Array<(code: number | null) => void> = [];

  launch(config: BridgeLaunchConfig): void {
    if (this.launchError) throw this.launchError;
    this.launches.push(config);
    this.running = true;
  }
  isRunning(): boolean {
    return this.running;
  }
  requestStop(): void {
    this.stopRequests += 1;
    if (this.exitOnStop) this.exit(0);
  }
  /** Contrôles de la session Claude demandés à l'hôte (#157). */
  signInChecks = 0;
  requestClaudeSignInCheck(): void {
    this.signInChecks += 1;
  }
  requestLinkCode(requestId: number): void {
    this.linkCodeRequests.push(requestId);
  }
  /** `requestId` des questions « agents au travail » reçues (#81). */
  readonly runningAgentsRequests: number[] = [];
  requestRunningAgents(requestId: number): void {
    this.runningAgentsRequests.push(requestId);
  }
  /** Réponses d'accord local renvoyées à l'hôte. */
  readonly consentAnswers: Array<{ requestId: number; decision: ConsentAnswer }> = [];
  answerConsent(requestId: number, decision: ConsentAnswer): void {
    this.consentAnswers.push({ requestId, decision });
  }
  /** Avancement et résultat de mise à jour renvoyés à l'hôte. */
  readonly updateProgress: Array<{ requestId: number; percent: number }> = [];
  readonly updatePrepared: Array<{ requestId: number; result: AppUpdatePreparation }> = [];
  reportUpdateProgress(requestId: number, percent: number): void {
    this.updateProgress.push({ requestId, percent });
  }
  reportUpdatePrepared(requestId: number, result: AppUpdatePreparation): void {
    this.updatePrepared.push({ requestId, result });
  }
  kill(): void {
    this.kills += 1;
    if (this.exitOnKill) this.exit(null);
  }
  onMessage(listener: (message: BridgeHostMessage) => void): void {
    this.messageListeners.push(listener);
  }
  onExit(listener: (code: number | null) => void): void {
    this.exitListeners.push(listener);
  }
  /** Message venu de l'hôte. */
  emit(message: BridgeHostMessage): void {
    for (const listener of this.messageListeners) listener(message);
  }
  /** Fin du processus. */
  exit(code: number | null): void {
    if (!this.running) return;
    this.running = false;
    for (const listener of this.exitListeners) listener(code);
  }
}

export class FakeTrayView implements TrayView {
  readonly renders: Array<readonly TrayMenuEntry[]> = [];
  render(menu: readonly TrayMenuEntry[]): void {
    this.renders.push(menu);
  }
  get last(): readonly TrayMenuEntry[] {
    const menu = this.renders.at(-1);
    if (!menu) throw new Error("aucun rendu");
    return menu;
  }
}

export class InMemorySettingsStore implements SettingsStore {
  saved: ShellSettings[] = [];
  /** Faux : l'écriture échoue. */
  saveFailure: Error | null = null;
  constructor(private current: ShellSettings = DEFAULT_SHELL_SETTINGS) {}
  async load(): Promise<ShellSettings> {
    return this.current;
  }
  async save(settings: ShellSettings): Promise<void> {
    if (this.saveFailure) throw this.saveFailure;
    this.current = settings;
    this.saved.push(settings);
  }
}

export class FakeOpener implements SystemOpener {
  readonly opened: string[] = [];
  logsShown = 0;
  async openExternal(url: string): Promise<void> {
    this.opened.push(url);
  }
  async showLogs(): Promise<void> {
    this.logsShown += 1;
  }
}

export class FakeFolderPicker implements FolderPicker {
  readonly asked: string[] = [];
  constructor(public choice: string | null) {}
  async pick(current: string): Promise<string | null> {
    this.asked.push(current);
    return this.choice;
  }
}

export class FakeLoginItems implements LoginItems {
  enabled: boolean | null = null;
  constructor(
    private readonly supported = true,
    private readonly systemEnabled = false,
  ) {}
  isEnabled(): boolean {
    return this.enabled ?? this.systemEnabled;
  }
  isSupported(): boolean {
    return this.supported;
  }
  set(enabled: boolean): void {
    this.enabled = enabled;
  }
}

export class FakeClaudeLogin implements ClaudeLogin {
  starts = 0;
  failure: Error | null = null;
  async start(): Promise<void> {
    this.starts += 1;
    if (this.failure) throw this.failure;
  }
}

export class FakeQuitter implements AppQuitter {
  exits = 0;
  exit(): void {
    this.exits += 1;
  }
}

export class FakeSingleInstance implements SingleInstance {
  private listener: (() => void) | null = null;
  constructor(private readonly available = true) {}
  acquire(): boolean {
    return this.available;
  }
  onSecondInstance(listener: () => void): void {
    this.listener = listener;
  }
  /** L'utilisateur lance une seconde instance. */
  launchSecond(): void {
    this.listener?.();
  }
}

/** Minuteries déclenchées à la main. */
export class ManualScheduler implements Scheduler {
  private readonly tasks = new Map<number, { delayMs: number; task: () => void }>();
  private next = 0;
  schedule(delayMs: number, task: () => void): () => void {
    const id = this.next++;
    this.tasks.set(id, { delayMs, task });
    return () => void this.tasks.delete(id);
  }
  get pendingDelays(): number[] {
    return [...this.tasks.values()].map((t) => t.delayMs);
  }
  fireAll(): void {
    const due = [...this.tasks.values()];
    this.tasks.clear();
    for (const { task } of due) task();
  }
}

export class FakeLogger implements Logger {
  readonly infos: string[] = [];
  readonly errors: string[] = [];
  info(line: string): void {
    this.infos.push(line);
  }
  error(message: string): void {
    this.errors.push(message);
  }
}

/** Source de codes de lien : réponse réglable, demandes comptées. */
export class FakeLinkCodes implements LinkCodeSource {
  requests = 0;
  constructor(public outcome: LinkCodeOutcome = { kind: "unavailable" }) {}
  async issueLinkCode(): Promise<LinkCodeOutcome> {
    this.requests += 1;
    return this.outcome;
  }
}

export class FakeNotifier implements Notifier {
  readonly shown: Array<{ title: string; body: string }> = [];
  notify(title: string, body: string): void {
    this.shown.push({ title, body });
  }
}

/** Affichage de l'accord local piloté à la main : l'utilisateur « répond » quand le test le décide. */
export class FakeConsentPresenter implements ConsentPresenter {
  readonly prompts: ConsentPrompt[] = [];
  readonly signals: AbortSignal[] = [];
  private readonly resolvers: Array<(answer: ConsentAnswer) => void> = [];
  /** Faux : l'affichage lui-même échoue. */
  failure: Error | null = null;

  present(prompt: ConsentPrompt, signal: AbortSignal): Promise<ConsentAnswer> {
    if (this.failure) return Promise.reject(this.failure);
    this.prompts.push(prompt);
    this.signals.push(signal);
    return new Promise<ConsentAnswer>((resolve) => {
      this.resolvers.push(resolve);
      // Comme les vrais adapters : l'annulation ferme l'affichage, la réponse est un refus.
      signal.addEventListener("abort", () => resolve({ approved: false }), { once: true });
    });
  }

  /** L'utilisateur répond à la plus ancienne demande affichée. */
  answer(answer: ConsentAnswer): void {
    const resolve = this.resolvers.shift();
    if (!resolve) throw new Error("aucune demande affichée");
    resolve(answer);
  }
}

/** Programme de mise à jour de l'application en mémoire : l'issue est décidée par le test. */
export class FakeAppUpdater implements AppUpdater {
  prepares = 0;
  installs = 0;
  /** Appelée pendant `prepare` (progression). */
  during: (onProgress: (percent: number) => void) => void | Promise<void> = () => {};
  outcome: AppUpdatePreparation | Error = { kind: "ready", version: "1.2.3" };
  installError: Error | null = null;
  /** Évènements dans l'ordre, pour vérifier « arrêt du bridge puis installation ». */
  readonly journal: string[] = [];
  async prepare(onProgress: (percent: number) => void): Promise<AppUpdatePreparation> {
    this.prepares += 1;
    await this.during(onProgress);
    if (this.outcome instanceof Error) throw this.outcome;
    return this.outcome;
  }
  quitAndInstall(): void {
    this.installs += 1;
    this.journal.push("quitAndInstall");
    if (this.installError) throw this.installError;
  }
}
