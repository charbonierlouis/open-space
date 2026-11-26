import {
  FURNITURE_CATALOG,
  type FurnitureItem,
  type FurnitureKind,
} from "../domain/ambiance-furniture";
import type { PlacedRoom } from "../domain/floor-plan";
import { placeParts, shade, type LocalPart, type Primitive } from "./primitives";

const BOOK_COLORS = ["#c0392b", "#2e86c1", "#d4ac0d", "#27ae60", "#8e44ad", "#e67e22", "#16a085"];

/** Modèle d'un meuble dans son repère (centre de l'emprise, face à +Z, y vers le haut). */
const MODELS: Record<FurnitureKind, (item: FurnitureItem) => LocalPart[]> = {
  plant: () => [
    {
      part: "plant-pot",
      shape: "cylinder",
      offset: [0, 0.18, 0],
      size: [0.46, 0.36, 0.46],
      color: "#b5653a",
    },
    {
      part: "plant-leaves",
      shape: "sphere",
      offset: [0, 0.72, 0],
      size: [0.75, 0.7, 0.75],
      color: "#4fa05a",
    },
    {
      part: "plant-leaves",
      shape: "sphere",
      offset: [0.12, 1.12, 0.05],
      size: [0.44, 0.44, 0.44],
      color: "#63b86a",
    },
  ],
  lamp: () => [
    {
      part: "lamp-base",
      shape: "cylinder",
      offset: [0, 0.02, 0],
      size: [0.3, 0.04, 0.3],
      color: "#3f3f46",
    },
    {
      part: "lamp-pole",
      shape: "cylinder",
      offset: [0, 0.79, 0],
      size: [0.05, 1.5, 0.05],
      color: "#3f3f46",
    },
    {
      part: "lamp-shade",
      shape: "sphere",
      emissive: true,
      offset: [0, 1.62, 0],
      size: [0.4, 0.32, 0.4],
      color: "#ffe9a8",
    },
  ],
  arcade: ({ width, depth, color }) => [
    {
      part: "arcade-body",
      offset: [0, 0.55, 0],
      size: [width * 0.9, 1.1, depth * 0.9],
      color: "#26307a",
    },
    {
      part: "arcade-body",
      offset: [0, 1.5, -0.1],
      size: [width * 0.9, 0.8, depth * 0.62],
      color: "#26307a",
    },
    {
      part: "arcade-screen",
      emissive: true,
      offset: [0, 1.5, depth * 0.21],
      size: [width * 0.7, 0.5, 0.03],
      color: "#7cf5ff",
    },
    {
      part: "arcade-marquee",
      emissive: true,
      offset: [0, 1.98, -0.04],
      size: [width * 0.9, 0.2, depth * 0.6],
      color: color ?? "#ff3df2",
    },
    {
      part: "arcade-panel",
      offset: [0, 1.12, depth * 0.28],
      size: [width * 0.8, 0.06, 0.3],
      color: "#3f3f46",
    },
    {
      part: "arcade-stick",
      shape: "cylinder",
      offset: [0, 1.21, depth * 0.28],
      size: [0.05, 0.14, 0.05],
      color: "#ef4444",
    },
  ],
  "neon-post": ({ color }) => [
    { part: "neon-post-base", offset: [0, 0.05, 0], size: [0.4, 0.1, 0.4], color: "#18181b" },
    {
      part: "neon-post-tube",
      shape: "cylinder",
      emissive: true,
      offset: [0, 1.1, 0],
      size: [0.12, 2, 0.12],
      color: color ?? "#ff3df2",
    },
  ],
  sofa: ({ width, depth, color }) => {
    const base = color ?? "#8b6f5a";
    return [
      { part: "sofa-base", offset: [0, 0.225, 0], size: [width, 0.45, depth], color: base },
      {
        part: "sofa-back",
        offset: [0, 0.75, -(depth / 2 - 0.13)],
        size: [width, 0.6, 0.26],
        color: base,
      },
      {
        part: "sofa-arm",
        offset: [-(width / 2 - 0.13), 0.6, 0],
        size: [0.26, 0.3, depth],
        color: shade(base, 0.85),
      },
      {
        part: "sofa-arm",
        offset: [width / 2 - 0.13, 0.6, 0],
        size: [0.26, 0.3, depth],
        color: shade(base, 0.85),
      },
      {
        part: "sofa-cushion",
        offset: [0, 0.55, 0.1],
        size: [width - 0.6, 0.18, depth - 0.4],
        color: shade(base, 1.2),
      },
    ];
  },
  rug: ({ width, depth, color }) => [
    { part: "rug", offset: [0, 0.015, 0], size: [width, 0.03, depth], color: color ?? "#c0664f" },
    {
      part: "rug-inner",
      offset: [0, 0.035, 0],
      size: [width - 0.5, 0.02, depth - 0.5],
      color: shade(color ?? "#c0664f", 1.25),
    },
  ],
  bench: ({ width, depth }) => [
    { part: "bench-seat", offset: [0, 0.45, 0], size: [width, 0.12, depth], color: "#a47148" },
    {
      part: "bench-leg",
      offset: [-(width / 2 - 0.2), 0.2, 0],
      size: [0.1, 0.4, depth * 0.85],
      color: "#6b4a2b",
    },
    {
      part: "bench-leg",
      offset: [width / 2 - 0.2, 0.2, 0],
      size: [0.1, 0.4, depth * 0.85],
      color: "#6b4a2b",
    },
    {
      part: "bench-back",
      offset: [0, 0.82, -(depth / 2 - 0.05)],
      size: [width, 0.5, 0.08],
      color: "#a47148",
    },
  ],
  whiteboard: ({ width, depth }) => [
    {
      part: "whiteboard-frame",
      offset: [0, 1.4, 0],
      size: [width + 0.1, 1.3, 0.05],
      color: "#9ca3af",
    },
    {
      part: "whiteboard-panel",
      offset: [0, 1.4, depth * 0.06],
      size: [width, 1.2, 0.04],
      color: "#fafafa",
    },
    {
      part: "whiteboard-ink",
      offset: [-0.4, 1.6, depth * 0.06 + 0.03],
      size: [1.0, 0.05, 0.01],
      color: "#4f46e5",
    },
    {
      part: "whiteboard-ink",
      offset: [0.2, 1.4, depth * 0.06 + 0.03],
      size: [1.4, 0.05, 0.01],
      color: "#ef4444",
    },
    {
      part: "whiteboard-ink",
      offset: [-0.2, 1.2, depth * 0.06 + 0.03],
      size: [0.8, 0.05, 0.01],
      color: "#16a34a",
    },
    {
      part: "whiteboard-leg",
      offset: [-(width / 2 - 0.15), 0.38, 0],
      size: [0.07, 0.76, 0.4],
      color: "#6b7280",
    },
    {
      part: "whiteboard-leg",
      offset: [width / 2 - 0.15, 0.38, 0],
      size: [0.07, 0.76, 0.4],
      color: "#6b7280",
    },
  ],
  bookshelf: ({ width, depth }) => {
    const books: LocalPart[] = [];
    for (const [row, y] of [0.5, 1.0, 1.5].entries()) {
      for (let i = 0; i < 6; i += 1) {
        books.push({
          part: "bookshelf-book",
          offset: [-width / 2 + 0.25 + i * ((width - 0.5) / 5), y, depth / 2 + 0.01],
          size: [0.2, 0.32, 0.05],
          color: BOOK_COLORS[(row * 2 + i) % BOOK_COLORS.length]!,
        });
      }
    }
    return [
      { part: "bookshelf-body", offset: [0, 0.95, 0], size: [width, 1.9, depth], color: "#8a5a33" },
      ...books,
    ];
  },
};

/** Pièces du mobilier de l'ambiance de la pièce (catalogue du domaine), dans le repère de la scène. */
export function buildFurniturePrimitives(room: PlacedRoom): Primitive[] {
  return FURNITURE_CATALOG[room.ambiance].flatMap((item) =>
    placeParts(
      { x: room.center.x + item.x, z: room.center.z + item.z },
      item.rotationY,
      MODELS[item.kind](item),
    ),
  );
}
