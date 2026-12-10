/**
 * Lumière de l'étage selon l'heure locale (#15, « Journée de travail » 9 h – 18 h). Purement
 * cosmétique : matin doux, plein jour, fin de journée chaude, soir puis nuit tamisés. La scène reste
 * lisible à toute heure (plancher d'intensité, fond jamais noir). La direction du soleil ne change
 * pas : la carte d'ombres statique n'est jamais recalculée pour la lumière, seules les couleurs et
 * les intensités varient.
 */

/** Paramètres d'éclairage de la scène. Couleurs au format `#rrggbb`. */
export interface DayLighting {
  /** Lumière d'ambiance (hémisphérique) : couleur du ciel, du sol et intensité. */
  skyColor: string;
  groundColor: string;
  ambientIntensity: number;
  /** Soleil (lumière directionnelle qui porte les ombres). */
  sunColor: string;
  sunIntensity: number;
  /** Fond autour de l'étage. */
  background: string;
}

/** Plancher de lisibilité : jamais moins que ces intensités, même en pleine nuit. */
export const MIN_AMBIENT_INTENSITY = 0.85;
export const MIN_SUN_INTENSITY = 0.75;

/** Plein jour : la lumière d'origine de la scène. */
export const DAY_LIGHTING: DayLighting = {
  skyColor: "#ffffff",
  groundColor: "#b8ad98",
  ambientIntensity: 1.1,
  sunColor: "#ffffff",
  sunIntensity: 1.9,
  background: "#2e2a45",
};

const MORNING: DayLighting = {
  skyColor: "#f3f1ff",
  groundColor: "#aaa3a8",
  ambientIntensity: 0.95,
  sunColor: "#ffe9d2",
  sunIntensity: 1.35,
  background: "#2a2c4a",
};

const WARM: DayLighting = {
  skyColor: "#fff1e0",
  groundColor: "#b99a7c",
  ambientIntensity: 1.0,
  sunColor: "#ffb36b",
  sunIntensity: 1.7,
  background: "#3a2c45",
};

const DUSK: DayLighting = {
  skyColor: "#d9d2f0",
  groundColor: "#8f8195",
  ambientIntensity: 0.97,
  sunColor: "#ff9a6a",
  sunIntensity: 1.1,
  background: "#2a2342",
};

const NIGHT: DayLighting = {
  skyColor: "#b9c4ee",
  groundColor: "#7b7a9a",
  ambientIntensity: 0.92,
  sunColor: "#a9b9ff",
  sunIntensity: 0.85,
  background: "#22203a",
};

/** Points de passage (minutes depuis minuit, local) ; la nuit se boucle de minuit à minuit. */
const KEYFRAMES: readonly { minute: number; lighting: DayLighting }[] = [
  { minute: 0, lighting: NIGHT },
  { minute: 5 * 60 + 30, lighting: NIGHT },
  { minute: 7 * 60 + 30, lighting: MORNING },
  { minute: 9 * 60, lighting: DAY_LIGHTING },
  { minute: 16 * 60 + 30, lighting: DAY_LIGHTING },
  { minute: 18 * 60, lighting: WARM },
  { minute: 19 * 60 + 30, lighting: DUSK },
  { minute: 21 * 60 + 30, lighting: NIGHT },
  { minute: 24 * 60, lighting: NIGHT },
];

const MINUTES_PER_DAY = 24 * 60;

const channels = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const mixColor = (from: string, to: string, t: number): string => {
  const a = channels(from);
  const b = channels(to);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(a[i]! + (b[i]! - a[i]!) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
};

const mix = (from: DayLighting, to: DayLighting, t: number): DayLighting => ({
  skyColor: mixColor(from.skyColor, to.skyColor, t),
  groundColor: mixColor(from.groundColor, to.groundColor, t),
  ambientIntensity: from.ambientIntensity + (to.ambientIntensity - from.ambientIntensity) * t,
  sunColor: mixColor(from.sunColor, to.sunColor, t),
  sunIntensity: from.sunIntensity + (to.sunIntensity - from.sunIntensity) * t,
  background: mixColor(from.background, to.background, t),
});

/** Lumière à l'instant `now` (ms depuis l'epoch), selon l'heure locale de l'ordinateur. */
export function lightingAt(now: number): DayLighting {
  const date = new Date(now);
  const minute = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
  const clamped = Math.min(Math.max(minute, 0), MINUTES_PER_DAY);
  for (let i = 1; i < KEYFRAMES.length; i += 1) {
    const to = KEYFRAMES[i]!;
    if (clamped > to.minute) continue;
    const from = KEYFRAMES[i - 1]!;
    const span = to.minute - from.minute;
    return mix(from.lighting, to.lighting, span === 0 ? 1 : (clamped - from.minute) / span);
  }
  return NIGHT;
}

/** Écarts en dessous desquels deux lumières ne se distinguent pas à l'écran. */
const INTENSITY_STEP = 0.03;
const COLOR_STEP = 3;

const colorDistance = (a: string, b: string): number => {
  const x = channels(a);
  const y = channels(b);
  return Math.max(Math.abs(x[0] - y[0]), Math.abs(x[1] - y[1]), Math.abs(x[2] - y[2]));
};

/** La lumière a-t-elle assez changé pour valoir une nouvelle image ? (sinon la scène reste au repos) */
export function isNoticeableChange(applied: DayLighting, next: DayLighting): boolean {
  return (
    Math.abs(applied.ambientIntensity - next.ambientIntensity) >= INTENSITY_STEP ||
    Math.abs(applied.sunIntensity - next.sunIntensity) >= INTENSITY_STEP ||
    colorDistance(applied.skyColor, next.skyColor) >= COLOR_STEP ||
    colorDistance(applied.groundColor, next.groundColor) >= COLOR_STEP ||
    colorDistance(applied.sunColor, next.sunColor) >= COLOR_STEP ||
    colorDistance(applied.background, next.background) >= COLOR_STEP
  );
}
