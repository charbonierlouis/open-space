import { describe, expect, it, vi } from "vitest";
import type { LinkOutcome } from "../application/pair-with-link";
import { onceLink } from "./compose-link-computer";

describe("onceLink : une seule liaison par chargement de la page", () => {
  it("ne compose et n'exécute qu'une fois, même appelée deux fois (StrictMode)", async () => {
    const execute = vi.fn(() => Promise.resolve<LinkOutcome>("paired"));
    const compose = vi.fn(() => ({ execute }));
    const once = onceLink(compose);
    const [first, second] = [once(), once()];
    expect(first).toBe(second);
    await expect(first).resolves.toBe("paired");
    expect(compose).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
