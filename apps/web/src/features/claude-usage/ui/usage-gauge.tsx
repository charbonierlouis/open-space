"use client";

import type { MouseEventHandler, Ref } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { GaugeTone, GaugeView } from "./usage-view";

const FILL: Readonly<Record<GaugeTone, string>> = {
  neutral: "bg-line-strong",
  normal: "bg-accent",
  warning: "bg-warning",
  danger: "bg-danger",
};

/**
 * Jauge « Utilisation Claude » : un bouton qui ouvre « Ma journée ». Le nom accessible dit le
 * pourcentage ou le niveau (la couleur seule ne porte jamais l'information).
 */
export function UsageGauge({
  view,
  onClick,
  buttonRef,
}: {
  view: GaugeView;
  onClick: MouseEventHandler<HTMLButtonElement>;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={view.accessibleLabel}
      aria-haspopup="dialog"
      onClick={onClick}
      className={`flex min-h-11 items-center gap-2 rounded-2xl px-3 text-sm font-medium text-ink hover:bg-surface2 ${FOCUS_RING}`}
    >
      <span aria-hidden="true" className="text-xs text-muted">
        Claude
      </span>
      <span
        aria-hidden="true"
        className="h-1.5 w-14 overflow-hidden rounded-full bg-surface2 max-sm:w-8"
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
