import { beforeEach, describe, expect, it } from "vitest";
import type { BridgeChannel, ChannelSignal } from "./bridge-channel";
import type { Scheduler } from "./ports";
import type { ClaudeSignIn } from "../domain/claude-sign-in";
import { CLAUDE_RECHECK_MS, WatchClaudeSignIn } from "./watch-claude-sign-in";

/** Minuteries à temps virtuel (la couche application n'importe pas `@/testing`). */
class ManualScheduler implements Scheduler {
  private now = 0;
  private entries: Array<{ at: number; task: () => void; cancelled: boolean }> = [];
  schedule(delayMs: number, task: () => void): () => void {
    const entry = { at: this.now + delayMs, task, cancelled: false };
    this.entries.push(entry);
    return () => void (entry.cancelled = true);
  }
  get pendingDelays(): number[] {
    return this.entries.filter((e) => !e.cancelled).map((e) => e.at - this.now);
  }
  advance(ms: number): void {
    this.now += ms;
    const due = this.entries.filter((e) => !e.cancelled && e.at <= this.now);
    this.entries = this.entries.filter((e) => !due.includes(e));
    for (const e of due) e.task();
  }
}

class FakeChannel implements BridgeChannel {
  readonly posted: string[] = [];
  open = true;
  private readonly listeners = new Set<(signal: ChannelSignal) => void>();
  subscribe(listener: (signal: ChannelSignal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: { type: string }): boolean {
    if (!this.open) return false;
    this.posted.push(message.type);
    return true;
  }
  receive(message: { type: string; [k: string]: unknown }, replayed = false): void {
    for (const l of this.listeners) l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of this.listeners) l({ type: "unlinked" });
  }
  get subscribers(): number {
    return this.listeners.size;
  }
}

describe("WatchClaudeSignIn (#163)", () => {
  let channel: FakeChannel;
  let scheduler: ManualScheduler;
  let seen: ClaudeSignIn[];
  let stop: () => void;

  beforeEach(() => {
    channel = new FakeChannel();
    scheduler = new ManualScheduler();
    seen = [];
    stop = new WatchClaudeSignIn(channel, scheduler).start((s) => seen.push(s));
  });

  it("demande l'état à la liaison", () => {
    expect(channel.posted).toEqual(["claude.check"]);
  });

  it("non connecté : signalé, puis redemandé toutes les 60 s jusqu'à la reconnexion", () => {
    channel.receive({ type: "claude.checked", signIn: "signed_out" });
    expect(seen).toEqual(["signed_out"]);
    scheduler.advance(CLAUDE_RECHECK_MS);
    expect(channel.posted).toEqual(["claude.check", "claude.check"]);
    channel.receive({ type: "claude.checked", signIn: "signed_in" });
    expect(seen).toEqual(["signed_out", "signed_in"]);
    scheduler.advance(CLAUDE_RECHECK_MS * 3);
    expect(channel.posted).toHaveLength(2);
  });

  it("connecté ou inconnu : aucune nouvelle demande", () => {
    channel.receive({ type: "claude.checked", signIn: "signed_in" });
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("valeur non fiable hors union : lue comme unknown", () => {
    channel.receive({ type: "claude.checked", signIn: "api_key" });
    channel.receive({ type: "claude.checked" });
    expect(seen).toEqual(["unknown", "unknown"]);
  });

  it("ignore un message rejoué et les autres messages", () => {
    channel.receive({ type: "claude.checked", signIn: "signed_out" }, true);
    channel.receive({ type: "models.checked", models: { status: "unknown" } });
    expect(seen).toEqual([]);
  });

  it.each(["task.failed", "ceo.failed", "ceo.chat_failed"])(
    "%s not_signed_in (#216) prouve que Claude n'est pas connecté : signed_out, puis redemandé",
    (type) => {
      channel.receive({ type: "claude.checked", signIn: "signed_in" });
      channel.receive({ type, reason: "not_signed_in", message: "m" });
      expect(seen).toEqual(["signed_in", "signed_out"]);
      scheduler.advance(CLAUDE_RECHECK_MS);
      expect(channel.posted).toEqual(["claude.check", "claude.check"]);
    },
  );

  it("un autre échec, ou un échec rejoué, ne change pas l'état affiché", () => {
    channel.receive({ type: "claude.checked", signIn: "signed_in" });
    channel.receive({ type: "task.failed", reason: "execution_error", message: "m" });
    channel.receive({ type: "task.failed", reason: "not_signed_in", message: "m" }, true);
    expect(seen).toEqual(["signed_in"]);
  });

  it("déconnexion : unknown et plus de nouvelle demande ; stop désabonne", () => {
    channel.receive({ type: "claude.checked", signIn: "signed_out" });
    channel.unlink();
    expect(seen).toEqual(["signed_out", "unknown"]);
    expect(scheduler.pendingDelays).toEqual([]);
    stop();
    expect(channel.subscribers).toBe(0);
  });
});
