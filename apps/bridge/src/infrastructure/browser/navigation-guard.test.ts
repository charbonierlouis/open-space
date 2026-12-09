import type { Route } from "playwright-core";
import { describe, expect, it } from "vitest";
import { NavigationGuard } from "./playwright-browser-driver";

/** Route minimale : navigation de premier niveau vers `url` avec la méthode donnée. */
function route(url: string, method = "GET") {
  const calls: string[] = [];
  const fake = {
    request: () => ({
      isNavigationRequest: () => true,
      frame: () => ({ parentFrame: () => null }),
      url: () => url,
      method: () => method,
    }),
    continue: () => (calls.push("continue"), Promise.resolve()),
    abort: () => (calls.push("abort"), Promise.resolve()),
    fulfill: () => (calls.push("fulfill"), Promise.resolve()),
    fetch: () => {
      calls.push("fetch");
      return Promise.resolve({ status: () => 200, headers: () => ({}) });
    },
  } as unknown as Route;
  return { fake, calls };
}

describe("NavigationGuard : utilisateur aux commandes (prise de main)", () => {
  const guard = () => new NavigationGuard({ allowedDomains: ["example.com"] });

  it("règles de l'agent : hors liste et envoi non approuvé sont refusés", async () => {
    const g = guard();
    const other = route("https://autre.test/");
    await g.handle(other.fake);
    expect(other.calls).toEqual(["abort"]);
    const post = route("https://example.com/f", "POST");
    await g.handle(post.fake);
    expect(post.calls).toEqual(["fulfill"]);
  });

  it("utilisateur aux commandes : autres domaines, POST, aucune entrave, aucun avis, aucun hôte approuvé", async () => {
    const g = guard();
    g.userInControl(true);
    for (const [url, method] of [
      ["https://sso.autre.test/login", "GET"],
      ["https://example.com/f", "POST"],
      ["https://captcha.test/", "GET"],
    ] as const) {
      const r = route(url, method);
      await g.handle(r.fake);
      expect(r.calls).toEqual(["continue"]);
    }
    expect(g.notices).toEqual([]);
    expect(g.approvedHosts.size).toBe(0);
  });

  it("à la reprise, les règles de l'agent sont ré-armées et les hôtes visités ne sont pas approuvés", async () => {
    const g = guard();
    g.userInControl(true);
    await g.handle(route("https://sso.autre.test/").fake);
    g.userInControl(false);
    const again = route("https://sso.autre.test/");
    await g.handle(again.fake);
    expect(again.calls).toEqual(["abort"]);
    expect(g.isAllowed("https://sso.autre.test/")).toBe(false);
  });
});
