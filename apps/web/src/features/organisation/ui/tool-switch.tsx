"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";

/**
 * Interrupteur accessible (`role="switch"`, `aria-checked`) : le nom est celui du libellé fourni, la
 * position du bouton dit l'état sans dépendre de la couleur. Cible tactile de 44 px.
 */
export function ToolSwitch({
  checked,
  label,
  onChange,
  disabled = false,
  describedBy,
}: {
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  describedBy?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`flex h-11 w-14 shrink-0 items-center justify-center rounded-xl disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
    >
      <span
        aria-hidden="true"
        className={`flex h-7 w-12 items-center rounded-full border-2 px-0.5 transition-colors ${
          checked
            ? "justify-end border-[#4F46E5] bg-[#4F46E5]"
            : "justify-start border-[#8E8EA0] bg-white"
        }`}
      >
        <span className={`size-5 rounded-full ${checked ? "bg-white" : "bg-[#8E8EA0]"}`} />
      </span>
    </button>
  );
}

/** Pastille à initiale d'un outil (jamais de logo de service). */
export function ToolBadge({ initial }: { initial: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#E0E7FF] text-sm font-bold text-[#3730A3]"
    >
      {initial}
    </span>
  );
}
