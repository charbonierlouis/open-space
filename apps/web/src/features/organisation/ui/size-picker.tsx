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
          <span className="flex min-h-14 flex-col items-center justify-center rounded-2xl border-2 border-transparent bg-white px-2 py-1.5 text-center shadow-[0_0_0_1px_#E4E4EB] peer-checked:border-[#4F46E5] peer-checked:bg-[#EEF2FF] peer-checked:shadow-none peer-focus-visible:ring-2 peer-focus-visible:ring-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#4F46E5] peer-disabled:opacity-50">
            <span className="text-sm font-bold">{size.label}</span>
            <span className="text-xs text-[#5B5A66]">{size.seats} postes</span>
          </span>
        </label>
      ))}
    </div>
  );
}
