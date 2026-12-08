import {
  MAX_BROWSER_ACTION_TARGET_LENGTH,
  MAX_BROWSER_FRAME_DATA_LENGTH,
  MAX_BROWSER_FRAME_HEIGHT,
  MAX_BROWSER_FRAME_WIDTH,
} from "@open-space/shared/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import type { SessionEvent } from "../domain/session-events";
import { BridgeSessionLink, type ChannelLike, type ChannelMessage } from "./bridge-session-link";

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  private listener: ((s: { type: "message"; message: ChannelMessage }) => void) | null = null;
  subscribe(listener: (s: { type: "message"; message: ChannelMessage }) => void): () => void {
    this.listener = listener;
    return () => {
      this.listener = null;
    };
  }
  post(message: ChannelMessage): boolean {
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage): void {
    this.listener?.({ type: "message", message });
  }
}

const frame = {
  type: "browser.frame",
  agentId: "a1",
  taskId: "t1",
  seq: 4,
  data: "/9j/4AAQ+A==",
  width: 800,
  height: 600,
  url: "https://boutique-demo.fr/",
  timestamp: 99,
};
const action = {
  type: "browser.action",
  agentId: "a1",
  taskId: "t1",
  actionId: "x1",
  kind: "click",
  target: "bouton « Payer »",
  url: "https://boutique-demo.fr/panier",
  outcome: "awaiting_permission",
  sensitive: "purchase",
  requestId: "r1",
  timestamp: 12,
};

describe("BridgeSessionLink — navigateur", () => {
  let channel: FakeChannel;
  let events: SessionEvent[];

  beforeEach(() => {
    channel = new FakeChannel();
    events = [];
    new BridgeSessionLink(channel).subscribe((e) => events.push(e));
  });

  it("traduit browser.frame", () => {
    channel.receive(frame);
    expect(events).toEqual([
      {
        type: "browser_frame",
        agentId: "a1",
        taskId: "t1",
        frame: {
          seq: 4,
          data: "/9j/4AAQ+A==",
          width: 800,
          height: 600,
          url: "https://boutique-demo.fr/",
          at: 99,
        },
      },
    ]);
  });

  it("écarte une image invalide : données non base64, trop grosses, dimensions hors bornes", () => {
    channel.receive({ ...frame, data: "data:image/svg+xml,<svg onload=x>" });
    channel.receive({ ...frame, data: "A".repeat(MAX_BROWSER_FRAME_DATA_LENGTH + 1) });
    channel.receive({ ...frame, width: MAX_BROWSER_FRAME_WIDTH + 1 });
    channel.receive({ ...frame, height: MAX_BROWSER_FRAME_HEIGHT + 1 });
    channel.receive({ ...frame, height: 0 });
    channel.receive({ ...frame, seq: "4" });
    channel.receive({ ...frame, agentId: "" });
    expect(events).toEqual([]);
  });

  it("traduit browser.action et garde le texte de la page tel quel (texte brut)", () => {
    channel.receive(action);
    expect(events).toEqual([
      {
        type: "browser_action",
        agentId: "a1",
        taskId: "t1",
        action: {
          actionId: "x1",
          kind: "click",
          target: "bouton « Payer »",
          url: "https://boutique-demo.fr/panier",
          outcome: "awaiting_permission",
          sensitive: "purchase",
          requestId: "r1",
          at: 12,
        },
      },
    ]);
  });

  it("coupe une cible démesurée et écarte une action invalide", () => {
    channel.receive({ ...action, target: "z".repeat(MAX_BROWSER_ACTION_TARGET_LENGTH + 40) });
    expect((events[0] as { action: { target: string } }).action.target.length).toBeLessThanOrEqual(
      MAX_BROWSER_ACTION_TARGET_LENGTH,
    );
    channel.receive({ ...action, kind: "hack" });
    channel.receive({ ...action, outcome: "oups" });
    channel.receive({ ...action, sensitive: "?" });
    channel.receive({ ...action, actionId: "" });
    channel.receive({ ...action, typedLength: 1.5 });
    channel.receive({ ...action, typedLength: 10_000_000 });
    expect(events).toHaveLength(1);
  });

  it("traduit browser.state et écarte un état inconnu", () => {
    channel.receive({
      type: "browser.state",
      agentId: "a1",
      taskId: "t1",
      state: "taken_over",
      url: "https://boutique-demo.fr/",
      message: "Prise de main",
    });
    channel.receive({ type: "browser.state", agentId: "a1", state: "dancing" });
    expect(events).toEqual([
      {
        type: "browser_state",
        agentId: "a1",
        taskId: "t1",
        state: "taken_over",
        url: "https://boutique-demo.fr/",
        message: "Prise de main",
      },
    ]);
  });

  it("traduit les commandes du navigateur en messages du protocole", () => {
    const link = new BridgeSessionLink(channel);
    link.send({ type: "WatchBrowser", agentId: "a1" });
    link.send({ type: "UnwatchBrowser", agentId: "a1" });
    link.send({ type: "StopBrowser", agentId: "a1" });
    link.send({ type: "TakeOverBrowser", agentId: "a1" });
    link.send({ type: "ResumeBrowser", agentId: "a1" });
    expect(channel.posted).toEqual([
      { type: "browser.watch", agentId: "a1" },
      { type: "browser.unwatch", agentId: "a1" },
      { type: "browser.stop", agentId: "a1" },
      { type: "browser.takeover", agentId: "a1" },
      { type: "browser.resume", agentId: "a1" },
    ]);
  });
});
