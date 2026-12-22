import { OFFICE_SIZES } from "./office-options-view";

/** Taille de la pièce : 3 à 6 postes en boutons radio natifs (petit, moyen, grand, open space). */
export function SizePicker({
  name,
  value,
  onChange,
  disabled = false,
}: {
  name: string;
  value: number;
  onChange: (seats: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {OFFICE_SIZES.map((size) => (
        <label key={size.seats} className="relative block cursor-pointer">
          <input
            type="radio"
            name={name}
            value={size.seats}
            checked={value === size.seats}
            disabled={disabled}
            onChange={() => onChange(size.seats)}
            className="peer sr-only"
          />
          <span className="flex min-h-14 flex-col items-center justify-center rounded-2xl border-2 border-transparent bg-surface px-2 py-1.5 text-center shadow-[0_0_0_1px_var(--color-line)] peer-checked:border-accent peer-checked:bg-accent/10 peer-checked:shadow-none peer-focus-visible:ring-2 peer-focus-visible:ring-focus-halo peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-disabled:opacity-50">
            <span className="text-sm font-bold">{size.label}</span>
            <span className="text-xs text-muted">{size.seats} postes</span>
          </span>
        </label>
      ))}
    </div>
  );
}
