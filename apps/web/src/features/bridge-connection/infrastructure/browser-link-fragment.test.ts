import { describe, expect, it, vi } from "vitest";
import { BrowserLinkFragment, type FragmentWindow } from "./browser-link-fragment";

function fakeWindow(hash: string) {
  const replaceState = vi.fn((_state: unknown, _title: string, url: string) => {
    // Comme le navigateur : l'URL de remplacement n'a plus de fragment.
    if (!url.includes("#")) win.location.hash = "";
  });
  const win: FragmentWindow & { location: { hash: string } } = {
    location: { hash },
    history: { replaceState },
  };
  return { win, replaceState };
}

describe("BrowserLinkFragment", () => {
  it("lit le fragment puis l'efface de l'URL de l'onglet (replaceState vers /relier)", () => {
    const { win, replaceState } = fakeWindow("#code=K7M4QX&port=4317");
    const fragment = new BrowserLinkFragment(() => win);
    expect(fragment.take()).toBe("#code=K7M4QX&port=4317");
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/relier");
    expect(win.location.hash).toBe("");
  });

  it("une seule lecture par chargement : les appels suivants renvoient une chaîne vide", () => {
    const { win, replaceState } = fakeWindow("#code=K7M4QX&port=4317");
    const fragment = new BrowserLinkFragment(() => win);
    fragment.take();
    expect(fragment.take()).toBe("");
    expect(replaceState).toHaveBeenCalledTimes(1);
  });

  it("efface aussi un fragment invalide ou absent", () => {
    const { win, replaceState } = fakeWindow("");
    expect(new BrowserLinkFragment(() => win).take()).toBe("");
    expect(replaceState).toHaveBeenCalledWith(null, "", "/relier");
  });

  it("ne touche pas à la fenêtre avant le premier appel (rendu serveur possible)", () => {
    const resolve = vi.fn(() => fakeWindow("").win);
    new BrowserLinkFragment(resolve);
    expect(resolve).not.toHaveBeenCalled();
  });
});
