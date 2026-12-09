import { describe, expect, it } from "vitest";
import { FakeSessionLink } from "../../../testing/fake-session-link";
import { ControlBrowser } from "./control-browser";

describe("ControlBrowser", () => {
  it("envoie browser.stop, browser.takeover et browser.resume pour l'agent", () => {
    const link = new FakeSessionLink();
    const control = new ControlBrowser(link);
    expect(control.stop("a1")).toBe(true);
    expect(control.takeOver("a1")).toBe(true);
    expect(control.resume("a1")).toBe(true);
    expect(link.sent).toEqual([
      { type: "StopBrowser", agentId: "a1" },
      { type: "TakeOverBrowser", agentId: "a1" },
      { type: "ResumeBrowser", agentId: "a1" },
    ]);
  });

  it("renvoie false quand l'ordinateur n'est pas relié", () => {
    const link = new FakeSessionLink();
    link.linked = false;
    const control = new ControlBrowser(link);
    expect(control.stop("a1")).toBe(false);
    expect(link.sent).toEqual([]);
  });
});
