import { describe, expect, it } from "vitest";
import { BrowserVisibility, type DocumentLike } from "./browser-visibility";

function fakeDocument(state: "visible" | "hidden"): DocumentLike & { fire(): void } {
  const listeners = new Set<() => void>();
  return {
    visibilityState: state,
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
    fire: () => listeners.forEach((listener) => listener()),
  };
}

describe("BrowserVisibility : onglet visible ou caché", () => {
  it("lit l'état courant du document", () => {
    expect(new BrowserVisibility(() => fakeDocument("visible")).isVisible()).toBe(true);
    expect(new BrowserVisibility(() => fakeDocument("hidden")).isVisible()).toBe(false);
  });

  it("prévient des changements, jusqu'à l'arrêt", () => {
    const doc = fakeDocument("visible");
    const calls: number[] = [];
    const stop = new BrowserVisibility(() => doc).onChange(() => calls.push(1));
    doc.fire();
    stop();
    doc.fire();
    expect(calls).toEqual([1]);
  });
});
