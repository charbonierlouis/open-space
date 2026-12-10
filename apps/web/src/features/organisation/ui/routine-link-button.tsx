"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";

/** « ↻ Routine · chaque lundi à 8:00 » : le lien d'une tâche vers la routine qui l'a créée. */
export function RoutineLinkButton({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-label={`${label} (voir la routine)`}
      onClick={onOpen}
      className={`min-h-11 self-start rounded-lg px-1 text-left text-sm font-bold text-[#4338CA] underline enabled:hover:bg-[#EEF2FF] ${FOCUS_RING}`}
    >
      <span aria-hidden="true">↻ </span>
      {label}
    </button>
  );
}
