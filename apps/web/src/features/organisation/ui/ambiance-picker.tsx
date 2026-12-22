import { CHOICE, CHOICE_INPUT } from "@/shared/ui/surface";
import type { Ambiance } from "../domain/ambiance";
import { AMBIANCE_OPTIONS } from "./office-options-view";

/**
 * Choix de l'ambiance : une puce par ambiance (aperçu du mur et du sol) autour d'un bouton radio natif
 * (flèches, Espace). `name` regroupe les radios.
 */
export function AmbiancePicker({
  name,
  value,
  onChange,
  disabled = false,
}: {
  name: string;
  value: Ambiance;
  onChange: (ambiance: Ambiance) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {AMBIANCE_OPTIONS.map((option) => (
        <label key={option.id} className={CHOICE}>
          <input
            type="radio"
            name={name}
            value={option.id}
            checked={value === option.id}
            disabled={disabled}
            onChange={() => onChange(option.id)}
            className={CHOICE_INPUT}
          />
          <span
            aria-hidden="true"
            className="size-4 rounded"
            style={{
              background: `linear-gradient(to bottom, ${option.wall} 0 38%, ${option.floor} 38% 100%)`,
            }}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}
