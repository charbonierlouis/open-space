"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { USAGE_ALERT_ACTIONS } from "./usage-view";

const button = `min-h-11 rounded-xl px-4 text-sm font-bold ${FOCUS_RING}`;

/**
 * Bandeau d'alerte à 80 % : « Voir le détail » ouvre « Ma journée », « Compris » le masque jusqu'à
 * la remise à zéro. Région `status` (annonce polie, une fois à l'apparition).
 */
export function UsageAlertBanner({
  message,
  onDetail,
  onDismiss,
}: {
  message: string;
  onDetail: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[8.25rem] z-20 flex justify-center px-3 sm:top-[5.25rem]">
      <div
        role="status"
        className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-warning/10 bg-warning/10 px-4 py-3 text-sm text-warning shadow-[0_8px_24px_rgba(28,27,34,0.2)] sm:w-auto"
      >
        <p className="min-w-[14rem] flex-1 font-semibold">{message}</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onDetail}
            className={`${button} border border-warning bg-surface text-warning`}
          >
            {USAGE_ALERT_ACTIONS.detail}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className={`${button} bg-warning text-on-warning`}
          >
            {USAGE_ALERT_ACTIONS.dismiss}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Bandeau de pause à 100 % : les agents reprennent seuls à la remise à zéro. */
export function UsagePauseBanner({ message, onDetail }: { message: string; onDetail: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[8.25rem] z-20 flex justify-center px-3 sm:top-[5.25rem]">
      <div
        role="status"
        className="pointer-events-auto flex w-full max-w-xl flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-danger/10 bg-danger/10 px-4 py-3 text-sm text-danger shadow-[0_8px_24px_rgba(28,27,34,0.2)] sm:w-auto"
      >
        <p className="min-w-[14rem] flex-1 font-semibold">{message}</p>
        <button
          type="button"
          onClick={onDetail}
          className={`${button} border border-danger/40 bg-surface text-danger`}
        >
          {USAGE_ALERT_ACTIONS.detail}
        </button>
      </div>
    </div>
  );
}
