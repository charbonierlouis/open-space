"use client";

import { useId } from "react";
import type { ModelAvailability, ModelChoice } from "../domain/model-choice";
import { modelChoiceView, type GaugeView } from "./model-choice-view";

const FOCUS_WITHIN =
  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#4F46E5]";

/** Jauge visuelle (trois barres) ; masquée aux lecteurs d'écran, son texte les remplace. */
function Gauge({ gauge }: { gauge: GaugeView }) {
  return (
    <span className="flex items-center gap-2 text-xs text-[#4B4A55]">
      <span aria-hidden="true" className="flex gap-0.5">
        {[1, 2, 3].map((step) => (
          <span
            key={step}
            className={`h-2 w-4 rounded-sm ${step <= gauge.level ? "bg-[#4F46E5]" : "bg-[#D4D4DE]"}`}
          />
        ))}
      </span>
      <span>{gauge.text}</span>
    </span>
  );
}

/**
 * Le choix « Modèle Claude » en groupe de boutons radio : Par défaut, Haiku, Sonnet, Opus, chacun avec
 * sa description, ses trois jauges décrites en texte, le badge « Conseillé » et, si le compte n'y a pas
 * accès, un choix grisé avec son explication. Les règles viennent de `modelChoiceView`.
 */
export function ModelChoiceGroup({
  legend,
  value,
  recommended,
  availability,
  onChange,
  disabled = false,
  describedBy,
}: {
  /** Intitulé visible du groupe (« Modèle Claude »). */
  legend: string;
  /** Choix courant ; `custom` : modèle hors liste, aucun choix coché. */
  value: ModelChoice | "custom";
  recommended: ModelChoice | null;
  availability: ModelAvailability;
  onChange: (choice: ModelChoice) => void;
  disabled?: boolean;
  /** Id d'un texte qui complète le groupe (par exemple « prend effet à la prochaine tâche »). */
  describedBy?: string;
}) {
  const uid = useId();
  const view = modelChoiceView({ selected: value, recommended, availability });
  return (
    <div
      role="radiogroup"
      aria-labelledby={`${uid}-legend`}
      aria-describedby={
        [view.custom ? `${uid}-custom` : null, describedBy].filter(Boolean).join(" ") || undefined
      }
      className="flex min-w-0 flex-col gap-2"
    >
      <p id={`${uid}-legend`} className="text-sm font-bold">
        {legend}
      </p>
      {view.custom && (
        <p
          id={`${uid}-custom`}
          className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm text-[#78350F]"
        >
          <span className="font-bold">{view.custom.label}.</span> {view.custom.note}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {view.options.map((option) => {
          const id = `${uid}-${option.choice}`;
          const off = disabled || option.disabled;
          return (
            <li key={option.choice}>
              <label
                className={`flex min-h-11 items-start gap-3 rounded-xl border border-[#D4D4DE] p-3 has-checked:border-[#4F46E5] has-checked:bg-[#EEF2FF] ${FOCUS_WITHIN} ${
                  off ? "cursor-not-allowed bg-zinc-100 text-[#4B4A55]" : "cursor-pointer bg-white"
                }`}
              >
                <input
                  type="radio"
                  name={`${uid}-model`}
                  value={option.choice}
                  checked={option.selected}
                  disabled={off}
                  onChange={() => onChange(option.choice)}
                  aria-describedby={`${id}-desc${option.unavailableReason ? ` ${id}-why` : ""}`}
                  className="mt-0.5 size-5 shrink-0 accent-[#4F46E5]"
                />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-bold">
                    {option.label}
                    <span className="font-normal text-[#4B4A55]">· {option.tagline}</span>
                    {option.badge && (
                      <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-bold text-[#166534]">
                        {option.badge}
                      </span>
                    )}
                  </span>
                  <span id={`${id}-desc`} className="flex flex-col gap-1">
                    <span className="text-sm text-[#4B4A55]">{option.description}</span>
                    {option.gauges.length > 0 && (
                      <span className="flex flex-col gap-0.5">
                        {option.gauges.map((gauge) => (
                          <Gauge key={gauge.id} gauge={gauge} />
                        ))}
                      </span>
                    )}
                  </span>
                  {option.unavailableReason && (
                    <span id={`${id}-why`} className="text-sm font-medium text-[#78350F]">
                      {option.unavailableReason}
                    </span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
