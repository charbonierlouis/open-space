import { describe, expect, it } from "vitest";
import { FakeSessionLink } from "../../../testing/fake-session-link";
import { WatchBrowserView } from "./watch-browser-view";

const snapshot = { type: "snapshot", snapshot: { capacity: 2, running: [] } } as const;

describe("WatchBrowserView", () => {
  it("demande le flux quand la vue devient visible, une seule fois", () => {
    const link = new FakeSessionLink();
    const watch = new WatchBrowserView(link);
    watch.setVisible("a1", true);
    watch.setVisible("a1", true);
    expect(link.sent).toEqual([{ type: "WatchBrowser", agentId: "a1" }]);
  });

  it("n'envoie aucun browser.watch tant que la vue n'est pas visible", () => {
    const link = new FakeSessionLink();
    const watch = new WatchBrowserView(link);
    watch.setVisible("a1", false);
    expect(link.sent).toEqual([]);
  });

  it("se désabonne quand la vue est cachée (onglet caché ou panneau fermé)", () => {
    const link = new FakeSessionLink();
    const watch = new WatchBrowserView(link);
    watch.setVisible("a1", true);
    watch.setVisible("a1", false);
    watch.setVisible("a1", false);
    expect(link.sent).toEqual([
      { type: "WatchBrowser", agentId: "a1" },
      { type: "UnwatchBrowser", agentId: "a1" },
    ]);
  });

  it("suit chaque agent séparément", () => {
    const link = new FakeSessionLink();
    const watch = new WatchBrowserView(link);
    watch.setVisible("a1", true);
    watch.setVisible("a2", true);
    watch.setVisible("a1", false);
    expect(link.sent).toEqual([
      { type: "WatchBrowser", agentId: "a1" },
      { type: "WatchBrowser", agentId: "a2" },
      { type: "UnwatchBrowser", agentId: "a1" },
    ]);
  });

  it("réessaie à la liaison suivante quand l'ordinateur n'était pas relié", () => {
    const link = new FakeSessionLink();
    link.linked = false;
    const watch = new WatchBrowserView(link);
    const stop = watch.start();
    watch.setVisible("a1", true);
    expect(link.sent).toEqual([]);
    link.linked = true;
    link.emit(snapshot);
    expect(link.sent).toEqual([{ type: "WatchBrowser", agentId: "a1" }]);
    stop();
  });

  it("se réabonne après une reconnexion (l'abonnement est propre à la connexion)", () => {
    const link = new FakeSessionLink();
    const watch = new WatchBrowserView(link);
    watch.start();
    watch.setVisible("a1", true);
    link.emit({ type: "unlinked" });
    link.emit(snapshot);
    expect(link.sent).toEqual([
      { type: "WatchBrowser", agentId: "a1" },
      { type: "WatchBrowser", agentId: "a1" },
    ]);
  });

  it("ne se réabonne pas à une vue cachée pendant la coupure", () => {
    const link = new FakeSessionLink();
    const watch = new WatchBrowserView(link);
    watch.start();
    watch.setVisible("a1", true);
    link.emit({ type: "unlinked" });
    watch.setVisible("a1", false);
    link.emit(snapshot);
    expect(link.sent).toEqual([{ type: "WatchBrowser", agentId: "a1" }]);
  });

  it("n'écoute plus le lien après l'arrêt", () => {
    const link = new FakeSessionLink();
    const watch = new WatchBrowserView(link);
    const stop = watch.start();
    expect(link.listenerCount).toBe(1);
    stop();
    expect(link.listenerCount).toBe(0);
  });

  it("prévient quand le flux est abandonné (pour vider l'image affichée)", () => {
    const link = new FakeSessionLink();
    const released: string[] = [];
    const watch = new WatchBrowserView(link, (agentId) => released.push(agentId));
    watch.setVisible("a1", true);
    expect(released).toEqual([]);
    watch.setVisible("a1", false);
    expect(released).toEqual(["a1"]);
  });
});
