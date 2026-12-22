import { CHOICE, CHOICE_INPUT } from "@/shared/ui/surface";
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
    <div className="flex flex-wrap gap-2">
      {OFFICE_SIZES.map((size) => (
        <label key={size.seats} className={CHOICE}>
          <input
            type="radio"
            name={name}
            value={size.seats}
            checked={value === size.seats}
            disabled={disabled}
            onChange={() => onChange(size.seats)}
            className={CHOICE_INPUT}
          />
          <span>{size.label}</span>
          <span className="font-normal text-muted">{size.seats} postes</span>
        </label>
      ))}
    </div>
  );
}
