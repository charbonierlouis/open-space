import { CHOICE_CARD, CHOICE_INPUT } from "@/shared/ui/surface";
import type { Ambiance } from "../domain/ambiance";
import { AMBIANCE_OPTIONS, type AmbianceOption } from "./office-options-view";

/** Choix de l'ambiance d'un bureau : la grille des thèmes disponibles. `name` regroupe les radios. */
export function AmbiancePicker(props: {
  name: string;
  value: Ambiance;
  onChange: (ambiance: Ambiance) => void;
  disabled?: boolean;
}) {
  return <AmbianceGrid options={AMBIANCE_OPTIONS} {...props} />;
}

/**
 * Grille de thèmes : une carte par thème (vignette, nom, repère) autour d'un bouton radio natif
 * (flèches, Espace). Le nombre de colonnes suit la largeur disponible : 2, puis 3, puis 5.
 */
export function AmbianceGrid<Id extends string>({
  options,
  name,
  value,
  onChange,
  disabled = false,
}: {
  options: readonly (Omit<AmbianceOption, "id"> & { readonly id: Id })[];
  name: string;
  value: Id;
  onChange: (id: Id) => void;
  disabled?: boolean;
}) {
  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-2 @sm:grid-cols-3 @xl:grid-cols-5">
        {options.map((option) => (
          <label key={option.id} className={CHOICE_CARD}>
            <Thumbnail wall={option.wall} floor={option.floor} />
            <span className="flex items-start gap-2">
              <input
                type="radio"
                name={name}
                value={option.id}
                checked={value === option.id}
                disabled={disabled}
                onChange={() => onChange(option.id)}
                className={`${CHOICE_INPUT} mt-0.5`}
              />
              <span className="min-w-0 break-words">
                {option.label}
                {option.hint && (
                  <span className="block text-xs font-medium text-muted">{option.hint}</span>
                )}
              </span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** Vignette décorative : mur, sol et silhouette de mobilier (armoire, bureau et écran). */
function Thumbnail({ wall, floor }: { wall: string; floor: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 72"
      className="block h-auto w-full rounded-lg border border-line"
    >
      <rect data-part="wall" width="120" height="36" fill={wall} />
      <rect data-part="floor" y="36" width="120" height="36" fill={floor} />
      <g data-part="furniture">
        <rect x="10" y="22" width="20" height="40" rx="3" fill="#000000" fillOpacity="0.35" />
        <rect x="70" y="30" width="28" height="18" rx="2" fill="#121826" />
        <rect x="82" y="48" width="4" height="4" fill="#121826" />
        <rect x="62" y="52" width="48" height="5" rx="2" fill="#121826" />
        <rect x="66" y="57" width="3" height="9" fill="#121826" />
        <rect x="103" y="57" width="3" height="9" fill="#121826" />
      </g>
    </svg>
  );
}
