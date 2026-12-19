import { beforeEach, describe, expect, it } from "vitest";
import type { BridgeChannel, ChannelSignal } from "./bridge-channel";
import type { ClaudeSignIn } from "../domain/claude-sign-in";
import type { Scheduler } from "./ports";
import {
  CLAUDE_LOGIN_CHECK_MS,
  CLAUDE_LOGIN_START_TIMEOUT_MS,
  CLAUDE_LOGIN_TIMEOUT_MS,
  StartClaudeLogin,
  type ClaudeLoginState,
} from "./start-claude-login";

/** Minuteries à temps virtuel (la couche application n'importe pas `@/testing`). */
class ManualScheduler implements Scheduler {
  private now = 0;
  private entries: Array<{ at: number; task: () => void; cancelled: boolean }> = [];
  schedule(delayMs: number, task: () => void): () => void {
    const entry = { at: this.now + delayMs, task, cancelled: false };
    this.entries.push(entry);
    return () => void (entry.cancelled = true);
  }
  get pendingCount(): number {
    return this.entries.filter((e) => !e.cancelled).length;
  }
  advance(ms: number): void {
    const target = this.now + ms;
    for (;;) {
      const due = this.entries
        .filter((e) => !e.cancelled && e.at <= target)
        .sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.now = due.at;
      this.entries = this.entries.filter((e) => e !== due);
      due.task();
    }
    this.now = target;
  }
}

class FakeChannel implements BridgeChannel {
  readonly posted: Array<{ type: string }> = [];
  open = true;
  private readonly listeners = new Set<(signal: ChannelSignal) => void>();
  subscribe(listener: (signal: ChannelSignal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: { type: string }): boolean {
    if (!this.open) return false;
    this.posted.push(message);
    return true;
  }
  receive(message: { type: string; [k: string]: unknown }, replayed = false): void {
    for (const l of [...this.listeners])
      l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of [...this.listeners]) l({ type: "unlinked" });
  }
  get subscribers(): number {
    return this.listeners.size;
  }
  get postedTypes(): string[] {
    return this.posted.map((m) => m.type);
  }
}

describe("StartClaudeLogin (#216)", () => {
  let channel: FakeChannel;
  let scheduler: ManualScheduler;
  let version: number | null;
  let signInAtLaunch: ClaudeSignIn;
  let login: StartClaudeLogin;
  let seen: ClaudeLoginState[];

  beforeEach(() => {
    channel = new FakeChannel();
    scheduler = new ManualScheduler();
    version = 25;
    signInAtLaunch = "signed_out";
    login = new StartClaudeLogin(
      channel,
      scheduler,
      () => version,
      () => signInAtLaunch,
    );
    seen = [];
    login.subscribe((state) => seen.push(state));
  });

  it("au repos : rien n'est envoyé", () => {
    expect(login.state).toEqual({ phase: "idle" });
    expect(channel.posted).toEqual([]);
  });

  it("envoie claude.login sans aucun champ, puis attend la réponse du bridge", () => {
    expect(login.execute()).toBe(true);
    expect(channel.posted).toEqual([{ type: "claude.login" }]);
    expect(login.state).toEqual({ phase: "starting" });
  });

  it("n'envoie rien à un bridge dont la version négociée est inférieure à 25", () => {
    version = 24;
    expect(login.execute()).toBe(false);
    expect(channel.posted).toEqual([]);
    expect(login.state).toEqual({ phase: "idle" });
    version = null;
    expect(login.execute()).toBe(false);
  });

  it("session non liée : rien n'est lancé", () => {
    channel.open = false;
    expect(login.execute()).toBe(false);
    expect(login.state).toEqual({ phase: "idle" });
    expect(channel.subscribers).toBe(0);
  });

  it("une seconde demande pendant l'attente n'envoie pas de second terminal", () => {
    login.execute();
    expect(login.execute()).toBe(false);
    channel.receive({ type: "claude.login_started" });
    expect(login.execute()).toBe(false);
    expect(channel.postedTypes).toEqual(["claude.login"]);
  });

  describe("le bridge ne répond pas (#216)", () => {
    beforeEach(() => login.execute());

    it("sans réponse au bout de 15 s : échec no_terminal (instruction manuelle), canal libéré", () => {
      expect(CLAUDE_LOGIN_START_TIMEOUT_MS).toBe(15_000);
      scheduler.advance(CLAUDE_LOGIN_START_TIMEOUT_MS - 1);
      expect(login.state).toEqual({ phase: "starting" });
      scheduler.advance(1);
      expect(login.state).toEqual({ phase: "failed", reason: "no_terminal" });
      expect(scheduler.pendingCount).toBe(0);
      expect(channel.subscribers).toBe(0);
      // « Réessayer » repart sur un nouveau délai.
      expect(login.execute()).toBe(true);
      expect(login.state).toEqual({ phase: "starting" });
    });

    it("terminal ouvert à temps : le délai de démarrage ne s'applique plus", () => {
      channel.receive({ type: "claude.login_started" });
      scheduler.advance(CLAUDE_LOGIN_START_TIMEOUT_MS * 2);
      expect(login.state).toEqual({ phase: "waiting" });
    });

    it("échec annoncé à temps : le délai est annulé", () => {
      channel.receive({ type: "claude.login_failed", reason: "binary_not_found" });
      expect(scheduler.pendingCount).toBe(0);
    });

    it("une erreur du bridge pendant l'ouverture : échec no_terminal, sans attendre", () => {
      channel.receive({ type: "error", message: "claude.login indisponible" });
      expect(login.state).toEqual({ phase: "failed", reason: "no_terminal" });
      expect(scheduler.pendingCount).toBe(0);
    });

    it("une erreur d'une tâche ou d'une demande n'est pas la nôtre", () => {
      channel.receive({ type: "error", message: "x", taskId: "t1" });
      channel.receive({ type: "error", message: "x", requestId: "r1" });
      channel.receive({ type: "error", message: "x", agentId: "a1" });
      expect(login.state).toEqual({ phase: "starting" });
    });

    it("une erreur pendant l'attente du terminal ouvert est ignorée", () => {
      channel.receive({ type: "claude.login_started" });
      channel.receive({ type: "error", message: "x" });
      expect(login.state).toEqual({ phase: "waiting" });
    });
  });

  describe("fausse notification « Claude est connecté » (#216)", () => {
    const launch = (initial: ClaudeSignIn) => {
      signInAtLaunch = initial;
      login.execute();
      channel.receive({ type: "claude.login_started" });
    };

    it("déjà signed_in au lancement : un signed_in périmé ne notifie pas", () => {
      launch("signed_in");
      channel.receive({ type: "claude.checked", signIn: "signed_in" });
      expect(login.state).toEqual({ phase: "waiting" });
    });

    it("déjà signed_in au lancement : après un signed_out observé, le signed_in notifie", () => {
      launch("signed_in");
      channel.receive({ type: "claude.checked", signIn: "signed_out" });
      channel.receive({ type: "claude.checked", signIn: "signed_in" });
      expect(login.state).toEqual({ phase: "connected" });
    });

    it("signed_out au lancement : le premier signed_in notifie", () => {
      launch("signed_out");
      channel.receive({ type: "claude.checked", signIn: "signed_in" });
      expect(login.state).toEqual({ phase: "connected" });
    });

    it("état inconnu au lancement : le premier signed_in notifie", () => {
      launch("unknown");
      channel.receive({ type: "claude.checked", signIn: "signed_in" });
      expect(login.state).toEqual({ phase: "connected" });
    });

    it("le signed_out d'un lancement précédent ne compte pas pour le suivant", () => {
      launch("signed_in");
      channel.receive({ type: "claude.checked", signIn: "signed_out" });
      scheduler.advance(CLAUDE_LOGIN_TIMEOUT_MS);
      expect(login.state).toEqual({ phase: "idle" });
      launch("signed_in");
      channel.receive({ type: "claude.checked", signIn: "signed_in" });
      expect(login.state).toEqual({ phase: "waiting" });
    });
  });

  describe("terminal ouvert", () => {
    beforeEach(() => {
      login.execute();
      channel.receive({ type: "claude.login_started" });
    });

    it("attend la connexion et relance claude.check toutes les 10 s", () => {
      expect(login.state).toEqual({ phase: "waiting" });
      expect(CLAUDE_LOGIN_CHECK_MS).toBe(10_000);
      scheduler.advance(CLAUDE_LOGIN_CHECK_MS - 1);
      expect(channel.postedTypes).toEqual(["claude.login"]);
      scheduler.advance(1);
      expect(channel.postedTypes).toEqual(["claude.login", "claude.check"]);
      scheduler.advance(CLAUDE_LOGIN_CHECK_MS * 2);
      expect(channel.postedTypes).toEqual([
        "claude.login",
        "claude.check",
        "claude.check",
        "claude.check",
      ]);
    });

    it("une réponse signed_out continue l'attente", () => {
      channel.receive({ type: "claude.checked", signIn: "signed_out" });
      expect(login.state).toEqual({ phase: "waiting" });
      scheduler.advance(CLAUDE_LOGIN_CHECK_MS);
      expect(channel.postedTypes.at(-1)).toBe("claude.check");
    });

    it("signed_in : connecté, la surveillance s'arrête et le canal est libéré", () => {
      channel.receive({ type: "claude.checked", signIn: "signed_in" });
      expect(login.state).toEqual({ phase: "connected" });
      expect(scheduler.pendingCount).toBe(0);
      expect(channel.subscribers).toBe(0);
      scheduler.advance(CLAUDE_LOGIN_TIMEOUT_MS);
      expect(channel.postedTypes).toEqual(["claude.login"]);
    });

    it("après 5 minutes sans connexion : abandon, retour au repos, plus aucune demande", () => {
      expect(CLAUDE_LOGIN_TIMEOUT_MS).toBe(300_000);
      scheduler.advance(CLAUDE_LOGIN_TIMEOUT_MS);
      expect(login.state).toEqual({ phase: "idle" });
      const sent = channel.posted.length;
      scheduler.advance(CLAUDE_LOGIN_TIMEOUT_MS);
      expect(channel.posted).toHaveLength(sent);
      expect(scheduler.pendingCount).toBe(0);
      expect(channel.subscribers).toBe(0);
      // Le bouton revient : on peut recommencer.
      expect(login.execute()).toBe(true);
    });

    it("fermeture de la liaison : retour au repos, plus aucune demande", () => {
      channel.unlink();
      expect(login.state).toEqual({ phase: "idle" });
      expect(scheduler.pendingCount).toBe(0);
      expect(channel.subscribers).toBe(0);
    });

    it("ignore un message rejoué (session précédente)", () => {
      channel.receive({ type: "claude.checked", signIn: "signed_in" }, true);
      expect(login.state).toEqual({ phase: "waiting" });
    });

    it("dispose : arrête tout", () => {
      login.dispose();
      expect(scheduler.pendingCount).toBe(0);
      expect(channel.subscribers).toBe(0);
    });
  });

  describe("échec du lancement", () => {
    beforeEach(() => login.execute());

    it("binary_not_found : aucun terminal, aucune vérification", () => {
      channel.receive({ type: "claude.login_failed", reason: "binary_not_found" });
      expect(login.state).toEqual({ phase: "failed", reason: "binary_not_found" });
      expect(scheduler.pendingCount).toBe(0);
      expect(channel.subscribers).toBe(0);
    });

    it("no_terminal : la commande à la main est proposée", () => {
      channel.receive({ type: "claude.login_failed", reason: "no_terminal" });
      expect(login.state).toEqual({ phase: "failed", reason: "no_terminal" });
    });

    it("raison inconnue : traitée comme no_terminal", () => {
      channel.receive({ type: "claude.login_failed", reason: "spawn ENOENT C:/secret" });
      expect(login.state).toEqual({ phase: "failed", reason: "no_terminal" });
    });

    it("« Réessayer » renvoie la demande", () => {
      channel.receive({ type: "claude.login_failed", reason: "binary_not_found" });
      expect(login.execute()).toBe(true);
      expect(channel.postedTypes).toEqual(["claude.login", "claude.login"]);
      expect(login.state).toEqual({ phase: "starting" });
    });

    it("liaison perdue avant la réponse : retour au repos", () => {
      channel.unlink();
      expect(login.state).toEqual({ phase: "idle" });
      expect(channel.subscribers).toBe(0);
    });
  });

  it("dismiss : la notification « Claude est connecté » une fois vue, retour au repos", () => {
    login.execute();
    channel.receive({ type: "claude.login_started" });
    channel.receive({ type: "claude.checked", signIn: "signed_in" });
    login.dismiss();
    expect(login.state).toEqual({ phase: "idle" });
    login.dismiss();
    expect(seen.filter((s) => s.phase === "idle")).toHaveLength(1);
  });

  it("annonce chaque changement d'état à l'abonné, jamais deux fois le même", () => {
    login.execute();
    channel.receive({ type: "claude.login_started" });
    channel.receive({ type: "claude.checked", signIn: "signed_out" });
    channel.receive({ type: "claude.checked", signIn: "signed_in" });
    expect(seen.map((s) => s.phase)).toEqual(["starting", "waiting", "connected"]);
  });
});
