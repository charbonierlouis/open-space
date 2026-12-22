"use client";

import { useId } from "react";
import { Switch } from "@/shared/ui/switch";
import { useAmbianceSetting } from "./ambiance-provider";
import { AMBIANCE_TEXT, ambianceDescription } from "./ambiance-setting-view";

/**
 * Section « Affichage » de la fenêtre Réglages (#245). Quand le système impose « moins de mouvement »,
 * l'interrupteur est désactivé, montre le choix mémorisé, et la raison est écrite (et lue avec lui).
 */
export function AmbianceSettingSection() {
  const { userChoice, lockedBySystem, choose } = useAmbianceSetting();
  const uid = useId();
  return (
    <section aria-labelledby={`${uid}-title`} className="text-left">
      <h3 id={`${uid}-title`} className="text-lg font-bold">
        {AMBIANCE_TEXT.section}
      </h3>
      <div className="mt-3 flex min-h-11 items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{AMBIANCE_TEXT.label}</p>
          <p id={`${uid}-help`} className="text-sm text-muted">
            {ambianceDescription(lockedBySystem)}
          </p>
          {lockedBySystem && (
            <p className="mt-1 text-xs font-bold text-warning">{AMBIANCE_TEXT.lockedBadge}</p>
          )}
        </div>
        <Switch
          checked={userChoice}
          label={AMBIANCE_TEXT.label}
          describedBy={`${uid}-help`}
          disabled={lockedBySystem}
          onChange={choose}
        />
      </div>
    </section>
  );
}
