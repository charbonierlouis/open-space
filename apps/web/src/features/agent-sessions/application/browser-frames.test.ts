import { describe, expect, it } from "vitest";
import { FakeSessionLink } from "../../../testing/fake-session-link";
import type { BrowserFrame } from "../domain/session-events";
import { BrowserFrames } from "./browser-frames";

const frame = (seq: number): BrowserFrame => ({
  seq,
  data: "AAAA",
  width: 10,
  height: 5,
  url: "https://a.fr/",
  at: seq,
});
const frameEvent = (seq: number, agentId = "a1") =>
  ({ type: "browser_frame", agentId, taskId: "t1", frame: frame(seq) }) as const;

describe("BrowserFrames", () => {
  it("garde la dernière image de chaque agent et prévient seulement les abonnés de cet agent", () => {
    const link = new FakeSessionLink();
    const frames = new BrowserFrames(link);
    frames.start();
    const seen: string[] = [];
    frames.subscribe("a1", () => seen.push("a1"));
    frames.subscribe("a2", () => seen.push("a2"));
    link.emit(frameEvent(1));
    expect(frames.get("a1")?.seq).toBe(1);
    expect(frames.get("a2")).toBeNull();
    expect(seen).toEqual(["a1"]);
  });

  it("ignore une image plus ancienne ou identique à la dernière", () => {
    const link = new FakeSessionLink();
    const frames = new BrowserFrames(link);
    frames.start();
    link.emit(frameEvent(5));
    const kept = frames.get("a1");
    link.emit(frameEvent(4));
    link.emit(frameEvent(5));
    expect(frames.get("a1")).toBe(kept);
    link.emit(frameEvent(6));
    expect(frames.get("a1")?.seq).toBe(6);
  });

  it("vide l'image à l'abandon du flux, et prévient", () => {
    const link = new FakeSessionLink();
    const frames = new BrowserFrames(link);
    frames.start();
    link.emit(frameEvent(1));
    let notified = 0;
    frames.subscribe("a1", () => (notified += 1));
    frames.clear("a1");
    expect(frames.get("a1")).toBeNull();
    expect(notified).toBe(1);
    frames.clear("a1");
    expect(notified).toBe(1);
  });

  it("vide l'image quand le navigateur se ferme ou que le lien est perdu", () => {
    const link = new FakeSessionLink();
    const frames = new BrowserFrames(link);
    frames.start();
    link.emit(frameEvent(1));
    link.emit(frameEvent(1, "a2"));
    link.emit({ type: "browser_state", agentId: "a1", state: "idle" });
    expect(frames.get("a1")).toBeNull();
    expect(frames.get("a2")).not.toBeNull();
    link.emit({ type: "unlinked" });
    expect(frames.get("a2")).toBeNull();
  });

  it("n'écoute plus le lien après l'arrêt et se désabonne", () => {
    const link = new FakeSessionLink();
    const frames = new BrowserFrames(link);
    const stop = frames.start();
    let notified = 0;
    const off = frames.subscribe("a1", () => (notified += 1));
    off();
    link.emit(frameEvent(1));
    expect(notified).toBe(0);
    stop();
    expect(link.listenerCount).toBe(0);
  });
});
