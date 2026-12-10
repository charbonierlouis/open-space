"use client";

import { UsageAlertBanner, UsagePauseBanner } from "@/features/claude-usage/ui/usage-banner";
import { alertView, pauseView } from "@/features/claude-usage/ui/usage-view";
import { useLiveWork } from "../live-work-provider";
import { useDayClock } from "../my-day-provider";

/**
 * Bandeaux de l'utilisation de Claude : la pause à 100 % (les agents reprennent seuls) prime sur
 * l'alerte à 80 %. Masqués derrière une fenêtre modale (« Ma journée » porte alors le détail).
 */
export function UsageBanners({
  hidden,
  onOpenDetail,
}: {
  hidden: boolean;
  onOpenDetail: () => void;
}) {
  const { usage } = useLiveWork();
  const now = useDayClock();
  if (hidden) return null;
  const { pause, alert } = usage.state;
  if (pause) {
    return <UsagePauseBanner message={pauseView(pause, now).message} onDetail={onOpenDetail} />;
  }
  if (alert) {
    return (
      <UsageAlertBanner
        message={alertView(alert).message}
        onDetail={onOpenDetail}
        onDismiss={usage.acknowledgeAlert}
      />
    );
  }
  return null;
}
