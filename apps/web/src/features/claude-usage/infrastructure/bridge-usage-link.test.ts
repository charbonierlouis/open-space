import { MAX_USAGE_RESET_HORIZON_MS } from "@open-space/shared/domain";
import { beforeEach, describe, expect, it } from "vitest";
import type { UsageNotice } from "../application/ports";
import {
  BridgeUsageLink,
  MAX_OBSERVED_AHEAD_MS,
  toUsageState,
  type ChannelLike,
} from "./bridge-usage-link";

type Signal = Parameters<Parameters<ChannelLike["subscribe"]>[0]>[0];

class FakeChannel implements ChannelLike {
  private readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  receive(message: { type: string; [field: string]: unknown }): void {
    for (const l of this.listeners) l({ type: "message", message });
  }
  unlink(): void {
    for (const l of this.listeners) l({ type: "unlinked" });
  }
}

const OBSERVED = 1_700_000_000_000;
const available = (over: Record<string, unknown> = {}) => ({
  status: "available",
  observedAt: OBSERVED,
  ...over,
});

describe("toUsageState (valeurs non fiables du bridge)", () => {
  it("traduit un abonnement avec ses deux fenêtres", () => {
    expect(
      toUsageState(
        available({
          session: { percent: 62, resetsAt: OBSERVED + 3_600_000, level: "normal" },
          week: { level: "near_limit" },
        }),
      ),
    ).toEqual({
      kind: "available",
      observedAt: OBSERVED,
      session: { percent: 62, resetsAt: OBSERVED + 3_600_000, level: "normal" },
      week: { percent: null, resetsAt: null, level: "near_limit" },
    });
  });

  it("sans fenêtre : abonnement sans mesure", () => {
    expect(toUsageState(available())).toEqual({
      kind: "available",
      observedAt: OBSERVED,
      session: null,
      week: null,
    });
  });

  it("unavailable et unknown passent tels quels", () => {
    expect(toUsageState({ status: "unavailable" })).toEqual({ kind: "unavailable" });
    expect(toUsageState({ status: "unknown" })).toEqual({ kind: "unknown" });
  });

  it("statut hors union, absent ou non objet : unknown", () => {
    expect(toUsageState({ status: "paid" })).toEqual({ kind: "unknown" });
    expect(toUsageState({})).toEqual({ kind: "unknown" });
    expect(toUsageState(null)).toEqual({ kind: "unknown" });
    expect(toUsageState("available")).toEqual({ kind: "unknown" });
  });

  it("observedAt invalide : unknown", () => {
    for (const observedAt of ["1", 1.5, undefined, Number.NaN, -1]) {
      expect(toUsageState({ status: "available", observedAt })).toEqual({ kind: "unknown" });
    }
  });

  it("ignore une fenêtre au pourcentage invalide", () => {
    for (const percent of [101, -1, 12.5, "50", Number.NaN]) {
      expect(toUsageState(available({ session: { percent, level: "normal" } }))).toMatchObject({
        session: null,
      });
    }
  });

  it("ignore une fenêtre au niveau hors liste ou absent", () => {
    expect(toUsageState(available({ session: { level: "huge" } }))).toMatchObject({
      session: null,
    });
    expect(toUsageState(available({ session: { percent: 5 } }))).toMatchObject({ session: null });
  });

  it("ignore une fenêtre à la remise à zéro non entière ou trop lointaine", () => {
    expect(toUsageState(available({ session: { level: "normal", resetsAt: 1.5 } }))).toMatchObject({
      session: null,
    });
    expect(
      toUsageState(
        available({
          session: { level: "normal", resetsAt: OBSERVED + MAX_USAGE_RESET_HORIZON_MS + 1 },
        }),
      ),
    ).toMatchObject({ session: null });
    expect(
      toUsageState(
        available({
          session: { level: "normal", resetsAt: OBSERVED + MAX_USAGE_RESET_HORIZON_MS },
        }),
      ),
    ).toMatchObject({ session: { resetsAt: OBSERVED + MAX_USAGE_RESET_HORIZON_MS } });
  });

  it("ignore une fenêtre portant un champ inconnu (lien strict)", () => {
    expect(toUsageState(available({ session: { level: "normal", tokens: 12 } }))).toMatchObject({
      session: null,
    });
  });

  it("une fenêtre invalide n'invalide pas l'autre", () => {
    expect(
      toUsageState(available({ session: { level: "x" }, week: { percent: 3, level: "normal" } })),
    ).toMatchObject({ session: null, week: { percent: 3 } });
  });
});

describe("observedAt borné (#15)", () => {
  it("une observation datée du futur lointain est inconnue", () => {
    const now = OBSERVED;
    expect(toUsageState(available({ observedAt: now + MAX_OBSERVED_AHEAD_MS + 1 }), now)).toEqual({
      kind: "unknown",
    });
  });

  it("une marge d'horloge est tolérée ; le passé aussi", () => {
    const now = OBSERVED;
    expect(toUsageState(available({ observedAt: now + MAX_OBSERVED_AHEAD_MS }), now)).toMatchObject(
      {
        kind: "available",
      },
    );
    expect(toUsageState(available({ observedAt: 1 }), now)).toMatchObject({ kind: "available" });
  });
});

describe("BridgeUsageLink", () => {
  let channel: FakeChannel;
  let notices: UsageNotice[];

  beforeEach(() => {
    channel = new FakeChannel();
    notices = [];
    new BridgeUsageLink(channel).subscribe((n) => notices.push(n));
  });

  it("traduit claude.usage", () => {
    channel.receive({ type: "claude.usage", usage: { status: "unavailable" } });
    expect(notices).toEqual([{ type: "usage", usage: { kind: "unavailable" } }]);
  });

  it("un claude.usage sans usage lisible vaut unknown", () => {
    channel.receive({ type: "claude.usage" });
    expect(notices).toEqual([{ type: "usage", usage: { kind: "unknown" } }]);
  });

  it("une fin de tâche par la limite d'utilisation signale une coupure", () => {
    channel.receive({ type: "task.failed", reason: "usage_limit", taskId: "t", agentId: "a" });
    channel.receive({ type: "task.failed", reason: "execution_error" });
    expect(notices).toEqual([{ type: "limit_hit" }]);
  });

  it("ignore les autres messages et signale la perte du lien", () => {
    channel.receive({ type: "agent.status" });
    channel.unlink();
    expect(notices).toEqual([{ type: "unlinked" }]);
  });
});
