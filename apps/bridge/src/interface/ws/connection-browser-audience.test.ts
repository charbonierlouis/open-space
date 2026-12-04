import { describe, expect, it } from "vitest";
import { ConnectionBrowserAudience } from "./connection-browser-audience";

describe("ConnectionBrowserAudience (qui regarde quel agent)", () => {
  it("regarder est idempotent et suivi par agent", () => {
    const audience = new ConnectionBrowserAudience();
    expect(audience.watch("c1", "a1")).toBe("added");
    expect(audience.watch("c1", "a1")).toBe("already");
    expect(audience.isWatched("a1")).toBe(true);
    expect(audience.isWatched("a2")).toBe(false);
  });

  it("quatre agents au plus par connexion, la limite est propre à chaque connexion", () => {
    const audience = new ConnectionBrowserAudience();
    for (const a of ["a1", "a2", "a3", "a4"]) audience.watch("c1", a);
    expect(audience.watch("c1", "a5")).toBe("limit_reached");
    expect(audience.watch("c2", "a5")).toBe("added");
  });

  it("l'agent reste regardé tant qu'une connexion le regarde", () => {
    const audience = new ConnectionBrowserAudience();
    audience.watch("c1", "a1");
    audience.watch("c2", "a1");
    audience.unwatch("c1", "a1");
    expect(audience.isWatched("a1")).toBe(true);
    audience.unwatch("c2", "a1");
    expect(audience.isWatched("a1")).toBe(false);
  });

  it("la fermeture d'une connexion cesse tous ses regards, et seulement les siens", () => {
    const audience = new ConnectionBrowserAudience();
    audience.watch("c1", "a1");
    audience.watch("c1", "a2");
    audience.watch("c2", "a2");
    audience.release("c1");
    expect(audience.isWatched("a1")).toBe(false);
    expect(audience.isWatched("a2")).toBe(true);
    // La place est rendue : cette connexion peut de nouveau regarder.
    expect(audience.watch("c1", "a3")).toBe("added");
  });

  it("unwatch d'une connexion inconnue : sans effet", () => {
    const audience = new ConnectionBrowserAudience();
    expect(() => audience.unwatch("inconnue", "a1")).not.toThrow();
  });
});
