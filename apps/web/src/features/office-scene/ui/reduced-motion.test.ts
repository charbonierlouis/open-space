import { afterEach, describe, expect, it, vi } from "vitest";
import { watchReducedMotion } from "./reduced-motion";

type Listener = () => void;
function stubMatchMedia(initial: boolean) {
  const listeners = new Set<Listener>();
  const query = {
    matches: initial,
    addEventListener: (_: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
  };
  vi.stubGlobal("window", { matchMedia: () => query });
  return {
    set(value: boolean) {
      query.matches = value;
      for (const listener of [...listeners]) listener();
    },
    count: () => listeners.size,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("watchReducedMotion : suit la préférence « moins de mouvement » en direct", () => {
  it("prévient du changement avec la nouvelle valeur", () => {
    const media = stubMatchMedia(false);
    const seen: boolean[] = [];
    watchReducedMotion((reduced) => seen.push(reduced));
    media.set(true);
    media.set(false);
    expect(seen).toEqual([true, false]);
  });

  it("l'abonnement se retire", () => {
    const media = stubMatchMedia(false);
    const stop = watchReducedMotion(() => {});
    expect(media.count()).toBe(1);
    stop();
    expect(media.count()).toBe(0);
  });

  it("sans navigateur : rien à surveiller", () => {
    vi.stubGlobal("window", undefined);
    expect(() => watchReducedMotion(() => {})()).not.toThrow();
  });
});
