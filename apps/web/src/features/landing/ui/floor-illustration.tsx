/**
 * Visuel de l'étage (SVG statique, aucune 3D, aucun script) : trois pièces en vue isométrique avec
 * leurs bureaux et leurs agents. Le SVG est masqué aux lecteurs d'écran (`aria-hidden`) ; la légende `sr-only` de `landing-page.tsx` en donne un équivalent texte.
 */

const W = 34; // demi-largeur d'une case
const H = 17; // demi-hauteur d'une case
const ORIGIN = { x: 300, y: 40 };

/** Case de grille (x, y, hauteur z) vers le plan de l'écran. */
const iso = (x: number, y: number, z = 0) =>
  `${ORIGIN.x + (x - y) * W},${ORIGIN.y + (x + y) * H - z}`;

const points = (...corners: [number, number, number?][]) =>
  corners.map(([x, y, z]) => iso(x, y, z ?? 0)).join(" ");

type Room = { x: number; y: number; w: number; d: number; floor: string; edge: string };

const ROOMS: readonly Room[] = [
  { x: 0, y: 0, w: 4, d: 4, floor: "#C7D2FE", edge: "#818CF8" },
  { x: 4.4, y: 0, w: 4, d: 4, floor: "#99F6E4", edge: "#2DD4BF" },
  { x: 2.2, y: 4.4, w: 4, d: 4, floor: "#FDE68A", edge: "#F59E0B" },
];

type Desk = { x: number; y: number; agent: string };

const DESKS: readonly Desk[] = [
  { x: 0.8, y: 0.8, agent: "#4F46E5" },
  { x: 2.2, y: 2.2, agent: "#7C3AED" },
  { x: 5.2, y: 0.8, agent: "#0F766E" },
  { x: 6.6, y: 2.2, agent: "#0E7490" },
  { x: 3, y: 5.2, agent: "#B45309" },
  { x: 4.4, y: 6.6, agent: "#BE185D" },
];

function RoomShape({ room }: { room: Room }) {
  const { x, y, w, d, floor, edge } = room;
  const t = 0.35; // épaisseur du sol
  return (
    <g>
      <polygon
        points={points([x, y + d], [x + w, y + d], [x + w, y + d, -t * 40], [x, y + d, -t * 40])}
        fill={edge}
      />
      <polygon
        points={points([x + w, y], [x + w, y + d], [x + w, y + d, -t * 40], [x + w, y, -t * 40])}
        fill={edge}
        opacity={0.75}
      />
      <polygon
        points={points([x, y], [x + w, y], [x + w, y + d], [x, y + d])}
        fill={floor}
        stroke={edge}
        strokeWidth={1.5}
      />
    </g>
  );
}

function DeskShape({ desk }: { desk: Desk }) {
  const { x, y, agent } = desk;
  const w = 1.2;
  const d = 0.7;
  const h = 14;
  const head = iso(x + 0.6, y + 1.05, 34).split(",");
  const body = iso(x + 0.6, y + 1.05, 18).split(",");
  return (
    <g>
      <polygon
        points={points([x, y, h], [x + w, y, h], [x + w, y + d, h], [x, y + d, h])}
        fill="#FFFFFF"
        stroke="#CBD5E1"
      />
      <polygon
        points={points([x, y + d, h], [x + w, y + d, h], [x + w, y + d], [x, y + d])}
        fill="#E2E8F0"
      />
      <polygon
        points={points([x + w, y, h], [x + w, y + d, h], [x + w, y + d], [x + w, y])}
        fill="#CBD5E1"
      />
      <rect
        x={Number(body[0]) - 7}
        y={Number(body[1])}
        width={14}
        height={14}
        rx={6}
        fill={agent}
      />
      <circle
        cx={Number(head[0])}
        cy={Number(head[1])}
        r={7}
        fill="#FDE68A"
        stroke={agent}
        strokeWidth={2}
      />
    </g>
  );
}

export function FloorIllustration({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 600 400"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      {ROOMS.map((room) => (
        <RoomShape key={`${room.x}-${room.y}`} room={room} />
      ))}
      {[...DESKS]
        .sort((a, b) => a.x + a.y - (b.x + b.y))
        .map((desk) => (
          <DeskShape key={`${desk.x}-${desk.y}`} desk={desk} />
        ))}
    </svg>
  );
}
