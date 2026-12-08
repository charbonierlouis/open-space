import { afterEach, describe, expect, it, vi } from "vitest";
import type { BridgeHostMessage } from "../../application/ports/bridge-host-message";
import { ShellBridgeUpdater } from "./shell-bridge-updater";

function setup(timeoutMs?: number) {
  const sent: BridgeHostMessage[] = [];
  const updater = new ShellBridgeUpdater(
    (message) => sent.push(message),
    timeoutMs === undefined ? {} : { timeoutMs },
  );
  return { updater, sent };
}

afterEach(() => vi.useRealTimers());

describe("ShellBridgeUpdater : relais hôte ↔ coque", () => {
  it("prepare envoie update-prepare, relaie la progression et rend le résultat de la coque", async () => {
    const { updater, sent } = setup();
    const seen: number[] = [];
    const result = updater.prepare((percent) => seen.push(percent));
    expect(sent).toEqual([{ type: "update-prepare", requestId: 0 }]);
    updater.handleProgress(0, 30);
    updater.handleProgress(0, 80);
    updater.handlePrepared(0, { kind: "ready", version: "1.2.3" });
    expect(await result).toEqual({ kind: "ready", version: "1.2.3" });
    expect(seen).toEqual([30, 80]);
  });

  it("ignore la progression et les résultats d'une autre demande (périmée ou inconnue)", async () => {
    const { updater } = setup();
    const seen: number[] = [];
    const result = updater.prepare((percent) => seen.push(percent));
    updater.handleProgress(99, 50);
    updater.handlePrepared(99, { kind: "up_to_date" });
    updater.handlePrepared(0, { kind: "failed" });
    expect(await result).toEqual({ kind: "failed" });
    expect(seen).toEqual([]);
    // Après le résultat, la progression tardive n'a plus d'effet.
    updater.handleProgress(0, 10);
    expect(seen).toEqual([]);
  });

  it("chaque préparation a son requestId", async () => {
    const { updater, sent } = setup();
    const first = updater.prepare(() => {});
    updater.handlePrepared(0, { kind: "up_to_date" });
    await first;
    const second = updater.prepare(() => {});
    updater.handlePrepared(1, { kind: "up_to_date" });
    await second;
    expect(sent).toEqual([
      { type: "update-prepare", requestId: 0 },
      { type: "update-prepare", requestId: 1 },
    ]);
  });

  it("une coque muette : failed après le délai", async () => {
    vi.useFakeTimers();
    const { updater } = setup(1_000);
    const result = updater.prepare(() => {});
    await vi.advanceTimersByTimeAsync(1_001);
    expect(await result).toEqual({ kind: "failed" });
  });

  it("install envoie update-install à la coque", async () => {
    const { updater, sent } = setup();
    await updater.install();
    expect(sent).toEqual([{ type: "update-install" }]);
  });
});
