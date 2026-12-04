import { beforeEach, describe, expect, it } from "vitest";
import type { ModelAvailability } from "../domain/model-choice";
import { BridgeModelAvailability } from "./bridge-model-availability";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  open = true;
  private readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    if (!this.open) return false;
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage, replayed = false): void {
    for (const l of this.listeners) l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of this.listeners) l({ type: "unlinked" });
  }
}

describe("BridgeModelAvailability", () => {
  let channel: FakeChannel;
  let bridge: BridgeModelAvailability;
  let seen: ModelAvailability[];

  beforeEach(() => {
    channel = new FakeChannel();
    bridge = new BridgeModelAvailability(channel);
    seen = [];
    bridge.subscribe((availability) => seen.push(availability));
  });

  describe("models.check", () => {
    it("envoie la commande sans champ", () => {
      expect(bridge.check()).toBe(true);
      expect(channel.posted).toEqual([{ type: "models.check" }]);
    });

    it("bridge non relié : rien n'est parti", () => {
      channel.open = false;
      expect(bridge.check()).toBe(false);
      expect(channel.posted).toEqual([]);
    });
  });

  describe("models.checked", () => {
    it("modèles accessibles connus", () => {
      channel.receive({
        type: "models.checked",
        models: { status: "known", available: ["haiku", "opus"] },
      });
      expect(seen).toEqual([{ status: "known", available: ["haiku", "opus"] }]);
    });

    it("statut inconnu", () => {
      channel.receive({ type: "models.checked", models: { status: "unknown" } });
      expect(seen).toEqual([{ status: "unknown" }]);
    });

    it("écarte les doublons", () => {
      channel.receive({
        type: "models.checked",
        models: { status: "known", available: ["opus", "opus", "haiku"] },
      });
      expect(seen).toEqual([{ status: "known", available: ["opus", "haiku"] }]);
    });

    it.each([
      ["un élément hors alias", { status: "known", available: ["opus", "modele-hors-liste"] }],
      ["un élément non textuel", { status: "known", available: ["opus", 3] }],
      ["available absent", { status: "known" }],
      ["available non tableau", { status: "known", available: "opus" }],
      ["une liste vide", { status: "known", available: [] }],
      ["un statut inconnu du protocole", { status: "maybe", available: ["opus"] }],
      ["un objet vide", {}],
      ["un texte", "opus"],
      ["null", null],
      ["un tableau", ["opus"]],
    ])("%s : traité comme inconnu (rien de grisé)", (_label, models) => {
      channel.receive({ type: "models.checked", models });
      expect(seen).toEqual([{ status: "unknown" }]);
    });

    it("models absent : traité comme inconnu", () => {
      channel.receive({ type: "models.checked" });
      expect(seen).toEqual([{ status: "unknown" }]);
    });

    it("borne la liste : une liste démesurée est inconnue", () => {
      channel.receive({
        type: "models.checked",
        models: { status: "known", available: Array.from({ length: 50 }, () => "opus") },
      });
      expect(seen).toEqual([{ status: "unknown" }]);
    });

    it("ignore un message rejoué (état d'une session précédente)", () => {
      channel.receive(
        { type: "models.checked", models: { status: "known", available: ["opus"] } },
        true,
      );
      expect(seen).toEqual([]);
    });

    it("ignore les autres messages", () => {
      channel.receive({ type: "tools.checked", tools: [] });
      channel.receive({ type: "task.started", taskId: "t" });
      expect(seen).toEqual([]);
    });
  });

  it("liaison perdue : les modèles accessibles ne sont plus fiables, retour à inconnu", () => {
    channel.unlink();
    expect(seen).toEqual([{ status: "unknown" }]);
  });

  it("se désabonne", () => {
    const later: ModelAvailability[] = [];
    const stop = bridge.subscribe((availability) => later.push(availability));
    stop();
    channel.receive({ type: "models.checked", models: { status: "unknown" } });
    expect(later).toEqual([]);
  });
});
