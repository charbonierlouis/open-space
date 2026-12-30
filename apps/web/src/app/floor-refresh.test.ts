import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganisationStatus } from "@/features/organisation/application/organisation-session";
import { FLOOR_REFRESH_MS, keepFloorFresh } from "./floor-refresh";

/** Étage affiché dans un onglet : compte ses relectures, onglet et état pilotés par le test. */
function floor({ visible = true, status = "ready" as OrganisationStatus } = {}) {
  const listeners = new Set<() => void>();
  let shown = visible;
  let current = status;
  const refresh = vi.fn(async () => {});
  const stop = keepFloorFresh(
    { getState: () => ({ status: current }), refresh },
    {
      get visibilityState() {
        return shown ? "visible" : "hidden";
      },
      addEventListener: (_type, listener) => listeners.add(listener),
      removeEventListener: (_type, listener) => listeners.delete(listener),
    },
  );
  return {
    refresh,
    stop,
    setStatus: (next: OrganisationStatus) => (current = next),
    setVisible: (next: boolean) => {
      shown = next;
      listeners.forEach((listener) => listener());
    },
  };
}

describe("keepFloorFresh : tâches créées hors de l'onglet (#254)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("relit l'étage à intervalle régulier, sans relecture au montage", () => {
    const { refresh } = floor();
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(FLOOR_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(FLOOR_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("ne relit rien tant que l'onglet est caché, puis relit dès le retour", () => {
    const { refresh, setVisible } = floor();
    setVisible(false);
    vi.advanceTimersByTime(3 * FLOOR_REFRESH_MS);
    expect(refresh).not.toHaveBeenCalled();
    setVisible(true);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each(["loading", "unavailable"] as const)("laisse l'état « %s » tranquille", (status) => {
    const { refresh, setStatus, setVisible } = floor({ status });
    vi.advanceTimersByTime(FLOOR_REFRESH_MS);
    setVisible(true);
    expect(refresh).not.toHaveBeenCalled();
    setStatus("ready");
    vi.advanceTimersByTime(FLOOR_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("s'arrête avec l'étage", () => {
    const { refresh, stop, setVisible } = floor();
    stop();
    vi.advanceTimersByTime(2 * FLOOR_REFRESH_MS);
    setVisible(true);
    expect(refresh).not.toHaveBeenCalled();
  });
});
