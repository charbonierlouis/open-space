import { describe, expect, it } from "vitest";
import { BroadcastLinkedSignal, type ChannelLike } from "./broadcast-linked-signal";

class FakeChannels {
  readonly opened: { name: string; posted: unknown[]; closed: boolean; channel: FakeChannel }[] =
    [];
  create = (name: string): ChannelLike => {
    const channel = new FakeChannel();
    this.opened.push({ name, posted: channel.posted, closed: false, channel });
    channel.onClose = () => {
      const entry = this.opened.find((item) => item.channel === channel);
      if (entry) entry.closed = true;
    };
    return channel;
  };
}

class FakeChannel implements ChannelLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  posted: unknown[] = [];
  onClose: () => void = () => {};
  postMessage(message: unknown) {
    this.posted.push(message);
  }
  close() {
    this.onClose();
  }
  receive(data: unknown) {
    this.onmessage?.({ data });
  }
}

describe("BroadcastLinkedSignal : « relié » entre onglets", () => {
  it('diffuse { type: "paired" } et rien d\'autre (jamais le token), puis ferme le canal', () => {
    const channels = new FakeChannels();
    new BroadcastLinkedSignal(channels.create).notifyPaired();
    expect(channels.opened).toHaveLength(1);
    expect(channels.opened[0]).toMatchObject({
      name: "open-space:link",
      posted: [{ type: "paired" }],
      closed: true,
    });
  });

  it("prévient l'écouteur quand un autre onglet est relié", () => {
    const channels = new FakeChannels();
    const calls: string[] = [];
    new BroadcastLinkedSignal(channels.create).onPaired(() => calls.push("paired"));
    channels.opened[0]?.channel.receive({ type: "paired" });
    expect(calls).toEqual(["paired"]);
  });

  it("ignore tout autre message", () => {
    const channels = new FakeChannels();
    const calls: string[] = [];
    new BroadcastLinkedSignal(channels.create).onPaired(() => calls.push("paired"));
    const channel = channels.opened[0]?.channel;
    for (const data of [null, "paired", { type: "other" }, { type: "paired", token: "x" }, 3]) {
      channel?.receive(data);
    }
    // Le message exact est { type: "paired" } : un message avec un champ en plus est écarté.
    expect(calls).toEqual([]);
  });

  it("ferme le canal quand on cesse d'écouter", () => {
    const channels = new FakeChannels();
    const stop = new BroadcastLinkedSignal(channels.create).onPaired(() => {});
    stop();
    expect(channels.opened[0]?.closed).toBe(true);
  });

  it("ne fait rien quand BroadcastChannel n'existe pas", () => {
    const signal = new BroadcastLinkedSignal(() => {
      throw new ReferenceError("BroadcastChannel is not defined");
    });
    expect(() => signal.notifyPaired()).not.toThrow();
    expect(() => signal.onPaired(() => {})()).not.toThrow();
  });
});
