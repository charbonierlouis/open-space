"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { NoticeCard } from "@/shared/ui/notice-card";
import { USAGE_ALERT_ACTIONS } from "./usage-view";

const button = `min-h-11 rounded-xl px-4 text-sm font-bold ${FOCUS_RING}`;
const secondary = `${button} border border-line-strong bg-surface2 text-ink hover:bg-line`;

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
    <div role="status">
      <NoticeCard tone="warning" message={message}>
        <button type="button" onClick={onDetail} className={secondary}>
          {USAGE_ALERT_ACTIONS.detail}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className={`${button} bg-accent text-on-accent hover:bg-accent-hover`}
        >
          {USAGE_ALERT_ACTIONS.dismiss}
        </button>
      </NoticeCard>
    </div>
  );
}

/** Bandeau de pause à 100 % : les agents reprennent seuls à la remise à zéro. */
export function UsagePauseBanner({ message, onDetail }: { message: string; onDetail: () => void }) {
  return (
    <div role="status">
      <NoticeCard tone="danger" message={message}>
        <button type="button" onClick={onDetail} className={secondary}>
          {USAGE_ALERT_ACTIONS.detail}
        </button>
      </NoticeCard>
    </div>
  );
}
