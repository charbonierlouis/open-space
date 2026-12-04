import { describe, expect, it } from "vitest";
import { MAX_WATCHED_AGENTS, WatchList } from "./watch-list";

describe("WatchList (agents regardés par une connexion)", () => {
  it("ajoute un agent, de façon idempotente", () => {
    const list = new WatchList();
    expect(list.watch("a1")).toBe("added");
    expect(list.watch("a1")).toBe("already");
    expect(list.agents()).toEqual(["a1"]);
  });

  it("refuse au-delà de quatre agents, sans rien changer", () => {
    expect(MAX_WATCHED_AGENTS).toBe(4);
    const list = new WatchList();
    for (const id of ["a1", "a2", "a3", "a4"]) expect(list.watch(id)).toBe("added");
    expect(list.watch("a5")).toBe("limit_reached");
    expect(list.agents()).toEqual(["a1", "a2", "a3", "a4"]);
    // Un agent déjà regardé ne compte pas deux fois.
    expect(list.watch("a2")).toBe("already");
  });

  it("libère une place quand on cesse de regarder", () => {
    const list = new WatchList();
    for (const id of ["a1", "a2", "a3", "a4"]) list.watch(id);
    expect(list.unwatch("a1")).toBe(true);
    expect(list.unwatch("a1")).toBe(false);
    expect(list.watch("a5")).toBe("added");
    expect(list.isWatching("a5")).toBe(true);
    expect(list.isWatching("a1")).toBe(false);
  });
});
