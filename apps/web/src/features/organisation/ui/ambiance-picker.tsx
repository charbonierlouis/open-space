import type { Ambiance } from "../domain/ambiance";
import { AMBIANCE_OPTIONS } from "./office-options-view";

/**
 * Choix de l'ambiance : quatre vignettes (sol et mur) en boutons radio natifs (flèches, Espace). `name`
 * regroupe les radios. La grille suit la largeur du conteneur (et non celle de l'écran) : 2 × 2 dans
 * une carte étroite, 4 colonnes quand la place y est.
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
    <div className="@container">
      <div className="grid grid-cols-2 gap-2 @md:grid-cols-4">
        {AMBIANCE_OPTIONS.map((option) => (
          <label key={option.id} className="relative block cursor-pointer">
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={value === option.id}
              disabled={disabled}
              onChange={() => onChange(option.id)}
              className="peer sr-only"
            />
            <span
              className={`flex min-h-11 flex-col gap-1.5 rounded-2xl border-2 border-transparent bg-surface p-1.5 text-center text-xs font-bold shadow-[0_0_0_1px_var(--color-line)] peer-checked:border-accent peer-checked:shadow-none peer-focus-visible:ring-2 peer-focus-visible:ring-focus-halo peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-disabled:opacity-50`}
            >
              <span
                aria-hidden="true"
                className="block h-9 rounded-xl"
                style={{
                  background: `linear-gradient(to bottom, ${option.wall} 0 38%, ${option.floor} 38% 100%)`,
                }}
              />
              <span className="min-w-0 leading-tight [overflow-wrap:anywhere]">{option.label}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
