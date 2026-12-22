import { FOCUS_RING } from "./focus-ring";

/** Apparence d'un onglet de la barre du bas : icône au-dessus du libellé, fond turquoise si actif. */
export function navTabClass(active: boolean): string {
  return `relative flex min-h-[3.75rem] w-full flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-center text-xs leading-tight font-medium ${active ? "bg-accent text-on-accent" : "text-ink hover:bg-surface2"} ${FOCUS_RING}`;
}

/** Surface d'une barre ou d'une carte posée sur la scène. */
export const FLOATING_SURFACE = "border border-line bg-surface shadow-[0_8px_24px_rgba(0,0,0,0.5)]";
