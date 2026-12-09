/** Plus grand nombre affiché sur l'écran mural du bureau du CEO (deux chiffres) ; au-delà, « 99+ ». */
export const MAX_SCREEN_COUNT = 99;

const clampCount = (count: number): number =>
  Number.isFinite(count) ? Math.min(MAX_SCREEN_COUNT, Math.max(0, Math.floor(count))) : 0;

/** Légende de l'écran : les tâches réparties par le CEO aujourd'hui, en français. */
export function ceoScreenCaption(count: number): string {
  const shown = clampCount(count);
  if (shown === 0) return "Aucune tâche répartie aujourd'hui";
  if (shown === 1) return "1 tâche répartie aujourd'hui";
  const label = count > MAX_SCREEN_COUNT ? `${MAX_SCREEN_COUNT}+` : `${shown}`;
  return `${label} tâches réparties aujourd'hui`;
}

/**
 * Segment lumineux d'un chiffre, dans le repère de l'écran : centré sur (0, 0), x vers la droite, y
 * vers le haut, tout dans [-1, 1] × [-0,5, 0,5].
 */
export interface ScreenSegment {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DIGIT_WIDTH = 0.5;
const DIGIT_HEIGHT = 0.8;
const THICKNESS = 0.1;
const DIGIT_GAP = 0.2;

/** Segments allumés de chaque chiffre : a haut, b haut droit, c bas droit, d bas, e bas gauche, f haut gauche, g milieu. */
const DIGIT_SEGMENTS = [
  "abcdef",
  "bc",
  "abged",
  "abgcd",
  "fgbc",
  "afgcd",
  "afgedc",
  "abc",
  "abcdefg",
  "abfgcd",
] as const;

const verticalHeight = DIGIT_HEIGHT / 2 - THICKNESS;
const SEGMENT_SHAPES: Record<string, ScreenSegment> = {
  a: { x: 0, y: DIGIT_HEIGHT / 2 - THICKNESS / 2, w: DIGIT_WIDTH - THICKNESS, h: THICKNESS },
  g: { x: 0, y: 0, w: DIGIT_WIDTH - THICKNESS, h: THICKNESS },
  d: { x: 0, y: -(DIGIT_HEIGHT / 2 - THICKNESS / 2), w: DIGIT_WIDTH - THICKNESS, h: THICKNESS },
  b: { x: DIGIT_WIDTH / 2 - THICKNESS / 2, y: DIGIT_HEIGHT / 4, w: THICKNESS, h: verticalHeight },
  c: { x: DIGIT_WIDTH / 2 - THICKNESS / 2, y: -DIGIT_HEIGHT / 4, w: THICKNESS, h: verticalHeight },
  f: {
    x: -(DIGIT_WIDTH / 2 - THICKNESS / 2),
    y: DIGIT_HEIGHT / 4,
    w: THICKNESS,
    h: verticalHeight,
  },
  e: {
    x: -(DIGIT_WIDTH / 2 - THICKNESS / 2),
    y: -DIGIT_HEIGHT / 4,
    w: THICKNESS,
    h: verticalHeight,
  },
};

/**
 * Chiffres à segments du nombre de tâches réparties (deux au plus, centrés ensemble) : les segments
 * allumés, que la scène dessine en pièces émissives. Valeur invalide : 0 ; au-delà de 99 : 99.
 */
export function ceoScreenDigits(count: number): ScreenSegment[] {
  const digits = [...String(clampCount(count))].map(Number);
  const pitch = DIGIT_WIDTH + DIGIT_GAP;
  return digits.flatMap((digit, index) => {
    const offset = (index - (digits.length - 1) / 2) * pitch;
    return [...DIGIT_SEGMENTS[digit]!].map((key) => {
      const shape = SEGMENT_SHAPES[key]!;
      return { ...shape, x: shape.x + offset };
    });
  });
}
