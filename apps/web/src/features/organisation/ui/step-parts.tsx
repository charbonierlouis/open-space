"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";

// Parties communes aux étapes de la boutique : embauche (#45) et duplication (#444).

export const STEP_FOOTER =
  "flex flex-wrap justify-end gap-2 max-sm:sticky max-sm:bottom-0 max-sm:-mx-5 max-sm:border-t max-sm:border-line max-sm:bg-surface max-sm:px-5 max-sm:py-3";

export const STEP_SUBMIT = `min-h-11 rounded-xl bg-accent px-5 py-2 text-sm font-bold text-on-accent hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50 max-sm:w-full ${FOCUS_RING}`;

/** « ← Boutique ». */
export function BackToShop({ id, onBack }: { id: string; onBack: () => void }) {
  return (
    <div>
      <button
        type="button"
        id={id}
        onClick={onBack}
        className={`min-h-11 rounded-xl px-3 py-2 text-sm font-bold text-accent hover:bg-accent/10 disabled:opacity-50 ${FOCUS_RING}`}
      >
        <span aria-hidden="true">← </span>Boutique
      </button>
    </div>
  );
}
