import { describe, expect, it } from "vitest";
import { Group } from "three";
import { createAgentAnchors } from "./agent-anchors";

describe("ce qui suit un agent (#345) : bulle, zone de clic, anneau", () => {
  it("se déplace avec lui, seulement lui", () => {
    const anchors = createAgentAnchors();
    const [ada, bob] = [new Group(), new Group()];
    anchors.attach("ada", ada);
    anchors.attach("bob", bob);
    anchors.move("ada", 3, 0.26, -2);
    expect(ada.position.toArray()).toEqual([3, 0.26, -2]);
    expect(bob.position.toArray()).toEqual([0, 0, 0]);
  });

  it("l'anneau au sol suit sans s'élever", () => {
    const anchors = createAgentAnchors();
    const ring = new Group();
    anchors.attach("ada", ring, { grounded: true });
    anchors.move("ada", 3, 0.26, -2);
    expect(ring.position.toArray()).toEqual([3, 0, -2]);
  });

  it("une bulle qui apparaît en plein trajet est placée tout de suite sur l'agent", () => {
    const anchors = createAgentAnchors();
    anchors.move("ada", 3, 0.26, -2);
    const bubble = new Group();
    anchors.attach("ada", bubble);
    expect(bubble.position.toArray()).toEqual([3, 0.26, -2]);
  });

  it("détaché : ne bouge plus", () => {
    const anchors = createAgentAnchors();
    const bubble = new Group();
    anchors.attach("ada", bubble)();
    anchors.move("ada", 1, 1, 1);
    expect(bubble.position.toArray()).toEqual([0, 0, 0]);
  });
});
