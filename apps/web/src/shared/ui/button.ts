import { FOCUS_RING } from "./focus-ring";

/**
 * Boutons et puces « Nuit néon » (maquette, page « 01 · Design system ») : cible de 44 px, angles de
 * 12 px. La largeur et le placement restent à l'appelant.
 */
const BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold " +
  "disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 " +
  FOCUS_RING;

export const BUTTON = {
  primary: `${BASE} bg-accent text-on-accent enabled:hover:bg-accent-hover`,
  secondary: `${BASE} border border-line-strong bg-surface2 text-ink enabled:hover:bg-line`,
  discrete: `${BASE} text-accent enabled:hover:bg-accent/10`,
  danger: `${BASE} bg-danger text-on-danger enabled:hover:opacity-90`,
} as const;

/** Puce de filtre ou d'onglet : la puce active est un aplat clair (elle se lit sans la couleur). */
export function chipClass(selected: boolean): string {
  const tone = selected
    ? "border-ink bg-ink text-night"
    : "border-line-strong bg-surface2 text-ink hover:bg-line";
  return `min-h-11 shrink-0 rounded-full border px-4 text-sm font-bold whitespace-nowrap ${tone} ${FOCUS_RING}`;
}
