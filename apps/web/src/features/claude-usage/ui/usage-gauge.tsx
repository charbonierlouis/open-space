"use client";

import type { MouseEventHandler, Ref } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { GaugeTone, GaugeView } from "./usage-view";

const FILL: Readonly<Record<GaugeTone, string>> = {
  neutral: "bg-[#8E8EA0]",
  normal: "bg-[#4F46E5]",
  warning: "bg-[#D97706]",
  danger: "bg-[#DC2626]",
};

/**
 * Jauge « Utilisation Claude » : un bouton qui ouvre « Ma journée ». Le nom accessible dit le
 * pourcentage ou le niveau (la couleur seule ne porte jamais l'information). `compact` : pastille
 * de l'en-tête des petits écrans (sans libellé).
 */
export function UsageGauge({
  view,
  onClick,
  buttonRef,
  compact = false,
  className = "",
}: {
  view: GaugeView;
  onClick: MouseEventHandler<HTMLButtonElement>;
  buttonRef?: Ref<HTMLButtonElement>;
  compact?: boolean;
  className?: string;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={view.accessibleLabel}
      aria-haspopup="dialog"
      onClick={onClick}
      className={`pointer-events-auto flex h-12 items-center gap-2 rounded-full bg-white ${compact ? "px-3" : "px-4"} text-sm font-semibold text-[#1C1B22] shadow-[0_2px_12px_rgba(28,27,34,0.2)] hover:bg-zinc-50 ${FOCUS_RING} ${className}`}
    >
      {!compact && <span className="whitespace-nowrap">Utilisation Claude</span>}
      <span
        aria-hidden="true"
        className="h-1.5 w-14 overflow-hidden rounded-full bg-[#E4E1DA] max-sm:w-6"
      >
        <span
          className={`block h-full rounded-full ${FILL[view.tone]}`}
          style={{
            width: `${view.percent ?? (view.level === "limit_reached" ? 100 : view.level === "near_limit" ? 85 : 0)}%`,
          }}
        />
      </span>
      <span aria-hidden="true" className="min-w-8 text-xs font-bold whitespace-nowrap">
        {view.valueText ?? "–"}
      </span>
    </button>
  );
}
