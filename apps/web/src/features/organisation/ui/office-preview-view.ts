import type { Ambiance } from "../domain/ambiance";
import { ambianceFloor } from "./office-options-view";

/** Un poste de la vignette : plein (couleur de l'agent) ou vide (`color` nul). */
export interface PreviewSeat {
  readonly cx: number;
  readonly cy: number;
  readonly color: string | null;
}

export interface OfficePreview {
  readonly width: number;
  readonly height: number;
  /** Sommets du losange du sol (« x,y x,y x,y x,y »). */
  readonly floorPoints: string;
  readonly floorColor: string;
  readonly seatRadius: number;
  readonly seats: readonly PreviewSeat[];
}

const WIDTH = 200;
const HEIGHT = 110;
const HALF_WIDTH = 92;
const HALF_HEIGHT = 46;
const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };

/**
 * Vignette isométrique d'un bureau : le sol à la couleur de l'ambiance, un rond par poste (couleur
 * de l'agent assis, ou vide). Les postes sont rangés sur deux rangées dans le losange. Pur : le SVG
 * ne fait que dessiner ce modèle.
 */
export function buildOfficePreview(options: {
  seats: number;
  occupantColors: readonly string[];
  ambiance: Ambiance;
}): OfficePreview {
  const { seats, occupantColors, ambiance } = options;
  const columns = Math.ceil(seats / 2);
  const placed = Array.from({ length: seats }, (_, index): PreviewSeat => {
    const u = ((index % columns) + 0.5) / columns;
    const v = (Math.floor(index / columns) + 0.5) / 2;
    return {
      cx: round(CENTER.x + (u - v) * HALF_WIDTH * 0.8),
      cy: round(CENTER.y + (u + v - 1) * HALF_HEIGHT * 0.8),
      color: occupantColors[index] ?? null,
    };
  });
  const { x, y } = CENTER;
  return {
    width: WIDTH,
    height: HEIGHT,
    floorPoints: `${x},${y - HALF_HEIGHT} ${x + HALF_WIDTH},${y} ${x},${y + HALF_HEIGHT} ${x - HALF_WIDTH},${y}`,
    floorColor: ambianceFloor(ambiance),
    seatRadius: 8,
    seats: placed,
  };
}

const round = (value: number): number => Math.round(value * 100) / 100;
