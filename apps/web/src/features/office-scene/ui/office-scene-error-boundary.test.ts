import { afterEach, describe, expect, it, vi } from "vitest";
import { OfficeSceneErrorBoundary } from "./office-scene-error-boundary";

describe("OfficeSceneErrorBoundary", () => {
  afterEach(() => vi.restoreAllMocks());

  it("passe à l'état d'échec quand un enfant lève une erreur", () => {
    expect(OfficeSceneErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true });
  });

  it("affiche ses enfants tant qu'il n'y a pas d'échec", () => {
    const boundary = new OfficeSceneErrorBoundary({ children: "scène" });
    expect(boundary.state).toEqual({ failed: false });
    expect(boundary.render()).toBe("scène");
  });

  it("n'affiche rien (le fond de page reste) en cas d'échec", () => {
    const boundary = new OfficeSceneErrorBoundary({ children: "scène" });
    boundary.state = OfficeSceneErrorBoundary.getDerivedStateFromError();
    expect(boundary.render()).toBeNull();
  });

  it("journalise l'erreur en console, une fois", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const boundary = new OfficeSceneErrorBoundary({ children: null });
    const error = new Error("WebGL indisponible");
    boundary.componentDidCatch(error);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]).toContain(error);
  });

  it("prévient l'appelant de l'échec (les boutons de caméra se masquent)", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onError = vi.fn();
    const boundary = new OfficeSceneErrorBoundary({ children: null, onError });
    const error = new Error("WebGL indisponible");
    boundary.componentDidCatch(error);
    expect(onError).toHaveBeenCalledWith(error);
  });
});
