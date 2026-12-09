import { MAX_BROWSER_URL_LENGTH, type BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { BrowserFrame } from "../../domain/browser/frame";
import { ServerBrowserFrameChannel } from "./browser-frame-channel";

const frame = (over: Partial<BrowserFrame> = {}): BrowserFrame => ({
  agentId: "a1",
  taskId: "t1",
  seq: 3,
  data: "SU1BR0U=",
  width: 1280,
  height: 800,
  url: "https://example.com/",
  timestamp: 42,
  ...over,
});

function setup(congested = false) {
  const sent: Array<{ connectionId: string; event: BridgeEvent }> = [];
  const channel = new ServerBrowserFrameChannel({
    sendTo: (connectionId, event) => void sent.push({ connectionId, event }),
    isCongested: () => congested,
  });
  return { channel, sent };
}

describe("ServerBrowserFrameChannel", () => {
  it("envoie un message browser.frame à la seule connexion visée", () => {
    const { channel, sent } = setup();
    channel.send("c2", frame());
    expect(sent).toEqual([
      {
        connectionId: "c2",
        event: {
          type: "browser.frame",
          agentId: "a1",
          taskId: "t1",
          seq: 3,
          data: "SU1BR0U=",
          width: 1280,
          height: 800,
          url: "https://example.com/",
          timestamp: 42,
        },
      },
    ]);
  });

  it("borne l'URL affichée et les dimensions du protocole", () => {
    const { channel, sent } = setup();
    channel.send("c2", frame({ url: `https://example.com/${"a".repeat(5_000)}`, width: 4000 }));
    const event = sent[0]!.event as Extract<BridgeEvent, { type: "browser.frame" }>;
    expect(event.url.length).toBeLessThanOrEqual(MAX_BROWSER_URL_LENGTH);
    expect(event.width).toBe(1280);
  });

  it("reflète le retard de la connexion", () => {
    expect(setup(true).channel.isCongested("c1")).toBe(true);
    expect(setup(false).channel.isCongested("c1")).toBe(false);
  });
});
