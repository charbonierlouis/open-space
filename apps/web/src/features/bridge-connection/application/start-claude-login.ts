import { isCommandAllowedAt } from "../domain/command-policy";
import { toClaudeLoginFailure, type ClaudeLoginFailure } from "../domain/claude-login";
import { toClaudeSignIn } from "../domain/claude-sign-in";
import type { BridgeChannel } from "./bridge-channel";
import type { Scheduler } from "./ports";

/** Pendant la connexion, l'état de Claude est redemandé à ce rythme (#216). */
export const CLAUDE_LOGIN_CHECK_MS = 10_000;
/** Au-delà, la surveillance s'arrête et le bouton « Se connecter à Claude » revient (#216). */
export const CLAUDE_LOGIN_TIMEOUT_MS = 300_000;

/**
 * Où en est la connexion lancée depuis le site :
 *  - `starting` : `claude.login` envoyé, le bridge n'a pas encore répondu ;
 *  - `waiting` : un terminal est ouvert sur l'ordinateur, on vérifie toutes les 10 s ;
 *  - `failed` : aucun terminal n'a pu s'ouvrir (`reason`) ;
 *  - `connected` : Claude est connecté (à notifier, puis `dismiss`).
 */
export type ClaudeLoginState =
  | { readonly phase: "idle" }
  | { readonly phase: "starting" }
  | { readonly phase: "waiting" }
  | { readonly phase: "failed"; readonly reason: ClaudeLoginFailure }
  | { readonly phase: "connected" };

const IDLE: ClaudeLoginState = { phase: "idle" };

/**
 * Cas d'usage « Se connecter à Claude » (#216) : envoie `claude.login`, puis, une fois le terminal
 * ouvert (`claude.login_started`), relance `claude.check` toutes les 10 s pendant 5 minutes au plus.
 * La surveillance s'arrête dès `signed_in`, à la fermeture de la liaison ou au délai. La commande
 * n'est jamais envoyée à un bridge dont la version négociée est inférieure à v25.
 */
export class StartClaudeLogin {
  private current: ClaudeLoginState = IDLE;
  private readonly listeners = new Set<(state: ClaudeLoginState) => void>();
  private release: () => void = () => {};

  constructor(
    private readonly channel: BridgeChannel,
    private readonly scheduler: Scheduler,
    private readonly negotiatedVersion: () => number | null,
  ) {}

  get state(): ClaudeLoginState {
    return this.current;
  }

  subscribe(listener: (state: ClaudeLoginState) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Lance la connexion ; `false` si rien n'a été envoyé (déjà en cours, bridge ancien, non relié). */
  execute(): boolean {
    if (this.current.phase === "starting" || this.current.phase === "waiting") return false;
    if (!isCommandAllowedAt("claude.login", this.negotiatedVersion())) return false;
    this.release();
    const unsubscribe = this.channel.subscribe((signal) => this.onSignal(signal));
    this.release = unsubscribe;
    if (!this.channel.post({ type: "claude.login" })) {
      this.stop(IDLE);
      return false;
    }
    this.set({ phase: "starting" });
    return true;
  }

  /** La notification « Claude est connecté » a été vue : retour au repos. */
  dismiss(): void {
    if (this.current.phase === "connected") this.set(IDLE);
  }

  /** Arrête la surveillance (démontage), sans notifier. */
  dispose(): void {
    this.release();
    this.release = () => {};
    this.listeners.clear();
  }

  private onSignal(signal: Parameters<Parameters<BridgeChannel["subscribe"]>[0]>[0]): void {
    if (signal.type === "unlinked") return this.stop(IDLE);
    // Un message rejoué date de la session précédente : jamais un fait frais.
    if (signal.replayed) return;
    const { message } = signal;
    switch (message.type) {
      case "claude.login_started":
        if (this.current.phase === "starting") this.watch();
        return;
      case "claude.login_failed":
        if (this.current.phase === "starting") {
          this.stop({ phase: "failed", reason: toClaudeLoginFailure(message.reason) });
        }
        return;
      case "claude.checked":
        if (this.current.phase === "waiting" && toClaudeSignIn(message.signIn) === "signed_in") {
          this.stop({ phase: "connected" });
        }
        return;
    }
  }

  /** Terminal ouvert : vérification toutes les 10 s, abandon au bout de 5 minutes. */
  private watch(): void {
    this.set({ phase: "waiting" });
    let cancelCheck = () => {};
    const tick = () => {
      this.channel.post({ type: "claude.check" });
      cancelCheck = this.scheduler.schedule(CLAUDE_LOGIN_CHECK_MS, tick);
    };
    cancelCheck = this.scheduler.schedule(CLAUDE_LOGIN_CHECK_MS, tick);
    const cancelTimeout = this.scheduler.schedule(CLAUDE_LOGIN_TIMEOUT_MS, () => this.stop(IDLE));
    const unsubscribe = this.release;
    this.release = () => {
      cancelCheck();
      cancelTimeout();
      unsubscribe();
    };
  }

  private stop(next: ClaudeLoginState): void {
    this.release();
    this.release = () => {};
    this.set(next);
  }

  private set(next: ClaudeLoginState): void {
    if (next.phase === this.current.phase && next.phase !== "failed") return;
    this.current = next;
    for (const listener of [...this.listeners]) listener(next);
  }
}
