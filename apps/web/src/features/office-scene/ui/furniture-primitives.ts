import { type FurnitureItem, type FurnitureKind } from "../domain/ambiance-furniture";
import { CEO_SCREEN_THICKNESS, roomFurnitureOf } from "../domain/ceo-office";
import { COUNTER_HEIGHT, WAITING_DEPTH } from "../domain/coffee-corner";
import type { PlacedRoom } from "../domain/floor-plan";
import { placeParts, shade, type LocalPart, type Primitive } from "./primitives";

const BOOK_COLORS = ["#b9534a", "#3f6e8c", "#d9a441", "#5b7f57", "#7a5a8c", "#e8e4da"];

/** Feuillage : [x, y, z, largeur, hauteur, teinte] autour du pot. */
const LEAVES: readonly [number, number, number, number, number, string][] = [
  [0, 0.9, 0, 0.26, 0.82, "#3f7a54"],
  [-0.2, 0.76, 0.06, 0.24, 0.52, "#63a36a"],
  [0.2, 0.8, -0.04, 0.24, 0.6, "#4f8f5f"],
  [0.06, 0.68, 0.2, 0.3, 0.36, "#63a36a"],
  [-0.08, 0.98, -0.16, 0.2, 0.46, "#4f8f5f"],
];

const COFFEE_MACHINE = "#8a929c";
const CREAM = "#fafafa";

/** Modèle d'un meuble dans son repère (centre de l'emprise, face à +Z, y vers le haut). */
const MODELS: Record<FurnitureKind, (item: FurnitureItem) => LocalPart[]> = {
  plant: () => [
    { part: "plant-pot", offset: [0, 0.22, 0], size: [0.44, 0.44, 0.44], color: "#a35b41" },
    { part: "plant-pot-rim", offset: [0, 0.47, 0], size: [0.54, 0.08, 0.54], color: "#b9674a" },
    ...LEAVES.map(([x, y, z, width, height, color]): LocalPart => ({
      part: "plant-leaves",
      shape: "sphere",
      offset: [x, y, z],
      size: [width, height, width],
      color,
    })),
  ],
  lamp: () => [
    {
      part: "lamp-base",
      shape: "cylinder",
      offset: [0, 0.03, 0],
      size: [0.38, 0.06, 0.38],
      color: "#2b3040",
    },
    {
      part: "lamp-pole",
      shape: "cylinder",
      offset: [0, 0.95, 0],
      size: [0.05, 1.8, 0.05],
      color: "#3a4052",
    },
    {
      part: "lamp-shade",
      shape: "cylinder",
      emissive: true,
      offset: [0, 1.98, 0],
      size: [0.46, 0.34, 0.46],
      color: "#f2d9a6",
    },
  ],
  arcade: ({ width, depth, color }) => [
    {
      part: "arcade-body",
      offset: [0, 0.55, 0],
      size: [width * 0.9, 1.1, depth * 0.9],
      color: "#4e3563",
    },
    {
      part: "arcade-body",
      offset: [0, 1.5, -0.1],
      size: [width * 0.9, 0.8, depth * 0.62],
      color: "#4e3563",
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
      color: color ?? "#8fc3c9",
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
  rug: ({ width, depth, color, accent }) => [
    { part: "rug", offset: [0, 0.015, 0], size: [width, 0.03, depth], color: color ?? "#c0664f" },
    {
      part: "rug-inner",
      offset: [0, 0.035, 0],
      size: [width - 0.5, 0.02, depth - 0.5],
      color: accent ?? shade(color ?? "#c0664f", 1.25),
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
    ...["#f7d65c", "#f09bb0", "#9fd6a8", "#98c4ee"].map((color, i): LocalPart => ({
      part: "whiteboard-note",
      offset: [-width / 2 + 0.3 + i * 0.27, 1.82 - (i % 2) * 0.08, depth * 0.06 + 0.035],
      size: [0.2, 0.22, 0.01],
      color,
    })),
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
  armchair: ({ width, depth, color }) => {
    const base = color ?? "#3d4a63";
    return [
      {
        part: "armchair-seat",
        offset: [0, 0.3, 0.05],
        size: [width, 0.34, depth - 0.1],
        color: base,
      },
      {
        part: "armchair-cushion",
        offset: [0, 0.52, 0.1],
        size: [width - 0.3, 0.12, depth - 0.4],
        color: shade(base, 1.15),
      },
      {
        part: "armchair-back",
        offset: [0, 0.78, -(depth / 2 - 0.1)],
        size: [width, 0.8, 0.2],
        color: shade(base, 0.9),
      },
      {
        part: "armchair-arm",
        offset: [-(width / 2 - 0.1), 0.55, 0.05],
        size: [0.2, 0.3, depth - 0.1],
        color: shade(base, 0.85),
      },
      {
        part: "armchair-arm",
        offset: [width / 2 - 0.1, 0.55, 0.05],
        size: [0.2, 0.3, depth - 0.1],
        color: shade(base, 0.85),
      },
      {
        part: "armchair-foot",
        offset: [0, 0.07, 0.05],
        size: [width - 0.2, 0.14, depth - 0.3],
        color: "#2a2f3a",
      },
    ];
  },
  "coffee-table": ({ width, depth }) => [
    {
      part: "coffee-table-top",
      offset: [0, 0.42, 0],
      size: [width, 0.06, depth],
      color: "#f3f4f6",
    },
    {
      part: "coffee-table-shelf",
      offset: [0, 0.16, 0],
      size: [width - 0.2, 0.04, depth - 0.2],
      color: "#7c5a3a",
    },
    ...[
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ].map(([sx, sz]): LocalPart => ({
      part: "coffee-table-leg",
      offset: [sx! * (width / 2 - 0.08), 0.2, sz! * (depth / 2 - 0.08)],
      size: [0.06, 0.4, 0.06],
      color: "#2a2f3a",
    })),
    {
      part: "coffee-table-book",
      offset: [0.1, 0.48, 0.3],
      size: [0.3, 0.05, 0.4],
      color: "#c0392b",
    },
  ],
  // Écran mural (face à +Z) : cadre, dalle sombre ; les chiffres sont posés par `ceo-office-primitives`.
  "wall-screen": ({ width }) => [
    {
      part: "wall-screen-frame",
      offset: [0, 1.75, 0],
      size: [width + 0.14, 2.34, CEO_SCREEN_THICKNESS],
      color: "#1f2933",
    },
    {
      part: "wall-screen-panel",
      emissive: true,
      offset: [0, 1.75, CEO_SCREEN_THICKNESS / 2 + 0.01],
      size: [width, 2.2, 0.02],
      color: "#0e2a47",
    },
  ],
  // Même écran, sur un pied : à poser devant une cloison basse (le mur n'existe pas de ce côté).
  "standing-screen": ({ width, depth }) => [
    {
      part: "standing-screen-foot",
      offset: [0, 0.04, 0],
      size: [width * 0.4, 0.08, depth],
      color: "#1f2933",
    },
    {
      part: "standing-screen-post",
      offset: [0, 0.4, 0],
      size: [0.18, 0.64, 0.18],
      color: "#1f2933",
    },
    {
      part: "standing-screen-frame",
      offset: [0, 1.75, 0],
      size: [width + 0.14, 2.34, CEO_SCREEN_THICKNESS],
      color: "#1f2933",
    },
    {
      part: "standing-screen-panel",
      emissive: true,
      offset: [0, 1.75, CEO_SCREEN_THICKNESS / 2 + 0.01],
      size: [width, 2.2, 0.02],
      color: "#0e2a47",
    },
  ],
  // Coin café (#344) : comptoir bas, plan de travail, machine et tasses ; un tapis marque où l'on se tient.
  "coffee-counter": ({ width, depth, color }) => {
    const base = color ?? "#b98a5b";
    return [
      {
        part: "coffee-counter-body",
        offset: [0, (COUNTER_HEIGHT - 0.08) / 2, 0],
        size: [width - 0.1, COUNTER_HEIGHT - 0.08, depth - 0.1],
        color: base,
      },
      {
        part: "coffee-counter-top",
        offset: [0, COUNTER_HEIGHT - 0.04, 0],
        size: [width, 0.08, depth],
        color: shade(base, 1.25),
      },
      {
        part: "coffee-counter-machine",
        offset: [-0.55, COUNTER_HEIGHT + 0.27, -0.05],
        size: [0.6, 0.54, 0.42],
        color: COFFEE_MACHINE,
      },
      {
        part: "coffee-counter-panel",
        emissive: true,
        offset: [-0.55, COUNTER_HEIGHT + 0.42, 0.17],
        size: [0.4, 0.1, 0.02],
        color: "#ffb454",
      },
      {
        part: "coffee-counter-spout",
        offset: [-0.55, COUNTER_HEIGHT + 0.24, 0.2],
        size: [0.16, 0.06, 0.1],
        color: "#1f2933",
      },
      ...[0.2, 0.42, 0.64].map((x): LocalPart => ({
        part: "coffee-counter-cup",
        shape: "cylinder",
        offset: [x, COUNTER_HEIGHT + 0.06, 0.05],
        size: [0.12, 0.12, 0.12],
        color: CREAM,
      })),
      {
        part: "coffee-counter-mat",
        offset: [0, 0.015, depth / 2 + WAITING_DEPTH / 2],
        size: [width, 0.03, WAITING_DEPTH - 0.1],
        color: shade(base, 1.35),
      },
    ];
  },
  bookshelf: ({ width, depth }) => {
    const shelves = [0.12, 0.72, 1.32];
    const count = Math.floor((width - 0.2) / 0.16);
    return [
      {
        part: "bookshelf-body",
        offset: [0, 0.98, 0],
        size: [width, 1.96, depth],
        color: "#633f29",
      },
      {
        part: "bookshelf-top",
        offset: [0, 1.99, 0],
        size: [width + 0.08, 0.06, depth + 0.06],
        color: "#8b6142",
      },
      ...shelves.flatMap((y, row): LocalPart[] => [
        {
          part: "bookshelf-shelf",
          offset: [0, y, depth / 2 + 0.02],
          size: [width - 0.1, 0.06, 0.06],
          color: "#8b6142",
        },
        ...Array.from({ length: count }, (_, i): LocalPart => {
          const height = 0.36 + ((i + row) % 3) * 0.05;
          return {
            part: "bookshelf-book",
            offset: [-width / 2 + 0.18 + i * 0.16, y + 0.03 + height / 2, depth / 2 + 0.01],
            size: [0.12, height, 0.04],
            color: BOOK_COLORS[(row * 2 + i) % BOOK_COLORS.length]!,
          };
        }),
      ]),
    ];
  },
};

/** Habillage du comptoir par ambiance (maquette de #244) : même gabarit, autre couleur. */
const COUNTER_COLORS: Record<PlacedRoom["ambiance"], string> = {
  light_wood: "#c08a4e",
  gaming: "#5a3f9e",
  garden: "#a8c69a",
  carpet: "#d98a6c",
};
const BREAK_ROOM_COUNTER = "#a0694a";

/** Pièces du mobilier de la pièce : celui de son ambiance, ou le mobilier fixe du bureau du CEO, et son coin café (#344), dans le repère de la scène. */
export function buildFurniturePrimitives(room: PlacedRoom): Primitive[] {
  const { coffeeCorner } = room;
  const color = room.kind === "break" ? BREAK_ROOM_COUNTER : COUNTER_COLORS[room.ambiance];
  const items = [
    ...roomFurnitureOf(room),
    ...(coffeeCorner ? [{ ...coffeeCorner.counter, color }] : []),
  ];
  return items.flatMap((item) =>
    placeParts(
      { x: room.center.x + item.x, z: room.center.z + item.z },
      item.rotationY,
      MODELS[item.kind](item),
    ),
  );
}
