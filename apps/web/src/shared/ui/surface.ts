import { FOCUS_RING } from "./focus-ring";

/** Surfaces « Nuit néon » (maquette, page « 01 · Design system ») : cartes, champs et choix. */

/** Carte d'une liste (bureau, workflow, routine, connecteur). */
export const CARD = "rounded-xl border border-line bg-surface2 p-3";

/** Champ de saisie ou liste déroulante. La largeur reste à l'appelant si elle diffère. */
export const FIELD =
  "min-h-11 w-full rounded-xl border border-line-strong bg-night px-4 py-2 text-sm text-ink aria-[invalid=true]:border-danger " +
  FOCUS_RING;

/** États communs aux choix : coché, désactivé, focus au clavier. */
const CHOICE_STATES =
  "has-[:checked]:border-accent has-[:checked]:shadow-[inset_0_0_0_1px_var(--color-accent)] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 " +
  "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus";

/**
 * Choix en puce autour d'un bouton radio natif visible : l'état se lit sur le rond coché, pas
 * seulement sur la couleur du contour.
 */
export const CHOICE =
  "flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line-strong bg-surface2 px-3 py-2 text-sm font-bold text-ink " +
  CHOICE_STATES;

/** Même choix en carte : une vignette au-dessus du rond et de son libellé. */
export const CHOICE_CARD =
  "flex min-h-11 min-w-0 cursor-pointer flex-col gap-2 rounded-xl border border-line-strong bg-surface2 p-2 text-sm font-bold text-ink " +
  CHOICE_STATES;

/** Le rond du choix, dans un libellé `CHOICE` (le contour de focus est porté par la puce). */
export const CHOICE_INPUT = "size-4 shrink-0 accent-accent focus-visible:outline-none";
