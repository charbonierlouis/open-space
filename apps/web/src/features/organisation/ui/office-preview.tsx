import type { Ambiance } from "../domain/ambiance";
import { buildOfficePreview } from "./office-preview-view";

/**
 * Vignette isométrique d'un bureau (décorative) : le sol à la couleur de l'ambiance, un rond par
 * poste, à la couleur de l'agent assis ou vide. Le nom, l'effectif et les avatars sont portés par la carte.
 */
export function OfficePreview({
  seats,
  occupantColors,
  ambiance,
}: {
  seats: number;
  occupantColors: readonly string[];
  ambiance: Ambiance;
}) {
  const preview = buildOfficePreview({ seats, occupantColors, ambiance });
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox={`0 0 ${preview.width} ${preview.height}`}
      className="h-full w-full"
      preserveAspectRatio="xMidYMid meet"
    >
      <polygon
        points={preview.floorPoints}
        fill={preview.floorColor}
        stroke="rgba(28,27,34,0.18)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {preview.seats.map((seat, index) =>
        seat.color ? (
          <circle
            key={index}
            cx={seat.cx}
            cy={seat.cy}
            r={preview.seatRadius}
            fill={seat.color}
            stroke="#ffffff"
            strokeWidth="2"
          />
        ) : (
          <circle
            key={index}
            cx={seat.cx}
            cy={seat.cy}
            r={preview.seatRadius}
            fill="rgba(255,255,255,0.35)"
            stroke="rgba(28,27,34,0.35)"
            strokeWidth="1.5"
            strokeDasharray="3 2"
          />
        ),
      )}
    </svg>
  );
}
