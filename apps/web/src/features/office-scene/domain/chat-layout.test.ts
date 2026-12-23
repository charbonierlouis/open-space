import { describe, expect, it } from "vitest";
import {
  PICTO_SIZE_PX,
  estimatePastilleWidthPx,
  resolveOverlaps,
  toScreen,
  type SinglePastille,
} from "./agent-bubble";
import { layoutChats, type ChatSpot } from "./chat-layout";
import { findCoffeeCorner } from "./coffee-corner";

const idle = (agentId: string, x = 0, z = 0): SinglePastille => ({
  mode: "full",
  bubble: {
    agentId,
    officeId: "o",
    name: "Alexandrine",
    state: "idle",
    text: "Disponible",
    position: { x, z },
    elevation: 1.8,
  },
});

/** Les deux vraies places du coin café, celles d'une discussion. */
const [left, right] = findCoffeeCorner({
  dimensions: { width: 12, depth: 10 },
  furniture: [],
  stations: [],
})!.places;
const chat: ChatSpot = {
  key: "a|b",
  agents: [
    { agentId: "a", x: left!.x, z: left!.z },
    { agentId: "b", x: right!.x, z: right!.z },
  ],
};

type View = { zoom: number; azimuth: number };
/** Taille à l'écran de la bulle « ••• » (style `chat` de `RoomLabel`), arrondie au-dessus. */
const CHAT_PX = { width: 48, height: 28 };

const boxOf = (
  at: { x: number; z: number },
  elevation: number,
  size: { width: number; height: number },
  view: View,
) => {
  const { x, y } = toScreen(at, elevation, view);
  return { left: x - size.width / 2, right: x + size.width / 2, bottom: y, top: y + size.height };
};
type Box = ReturnType<typeof boxOf>;
const overlap = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.bottom < b.top && b.bottom < a.top;

const pastilleBox = ({ bubble, mode }: SinglePastille, view: View) =>
  boxOf(
    bubble.position,
    bubble.elevation,
    mode === "icon"
      ? { width: PICTO_SIZE_PX, height: PICTO_SIZE_PX }
      : { width: estimatePastilleWidthPx(bubble), height: 48 },
    view,
  );

describe("layoutChats : pastilles et bulle d'une discussion (#249, critères 3 et 4)", () => {
  it("aucun recouvrement, du téléphone au plus près et sous tous les angles", () => {
    const step = Math.PI / 36;
    for (let zoom = 15; zoom <= 200; zoom += 5) {
      for (let azimuth = -Math.PI; azimuth < Math.PI; azimuth += step) {
        const { pastilles, bubbles } = layoutChats([idle("a"), idle("b")], [chat], {
          zoom,
          azimuth,
        });
        // La disposition n'est refaite qu'aux seuils : l'écran peut s'en écarter d'un demi-pas.
        for (const drift of [-0.5, 0, 0.5]) {
          const view = { zoom: zoom * 1.04 ** drift, azimuth: azimuth + drift * step };
          const [a, b] = pastilles.map((item) => pastilleBox(item, view)) as [Box, Box];
          const { x, z, elevation } = bubbles[0]!;
          const bubble = boxOf({ x, z }, elevation, CHAT_PX, view);
          const label = `zoom ${zoom}, cap ${azimuth.toFixed(2)}, écart ${drift}`;
          expect(overlap(a, b), `pastilles, ${label}`).toBe(false);
          expect(overlap(bubble, a) || overlap(bubble, b), `bulle, ${label}`).toBe(false);
          expect(bubble.bottom, label).toBeGreaterThan(Math.max(a.top, b.top));
        }
      }
    }
  });

  it("les deux pastilles sont en Picto, là où se tiennent les agents et non à leur poste", () => {
    const { pastilles } = layoutChats([idle("a", 50, 50), idle("b", 60, 60)], [chat], {
      zoom: 100,
      azimuth: 0,
    });
    expect(pastilles.map((item) => item.mode)).toEqual(["icon", "icon"]);
    expect(pastilles.map((item) => item.bubble.position)).toEqual(
      chat.agents.map(({ x, z }) => ({ x, z })),
    );
  });

  it("un collègue assis à côté, disponible lui aussi, se réduit au lieu de les couvrir", () => {
    const view = { zoom: 60, azimuth: Math.PI / 4 };
    const near = idle("c", left!.x, left!.z);
    const { pastilles } = layoutChats([near, idle("a"), idle("b")], [chat], view);
    const resolved = resolveOverlaps(pastilles, view);
    expect(resolved.find((item) => item.bubble.agentId === "c")!.mode).toBe("icon");
  });

  it("pastilles masquées (vue d'ensemble) : la bulle reste juste au-dessus des têtes", () => {
    const view = { zoom: 20, azimuth: 0 };
    const hidden = layoutChats([], [chat], view);
    const shown = layoutChats([idle("a"), idle("b")], [chat], view);
    expect(hidden.pastilles).toEqual([]);
    expect(hidden.bubbles[0]!.elevation).toBeCloseTo(2.1);
    expect(shown.bubbles[0]!.elevation).toBeGreaterThan(hidden.bubbles[0]!.elevation);
  });

  it("sans discussion : rien ne change", () => {
    const items = [idle("a"), idle("b")];
    const layout = layoutChats(items, [], { zoom: 60, azimuth: 0 });
    expect(layout.pastilles).toBe(items);
    expect(layout.bubbles).toEqual([]);
  });
});
