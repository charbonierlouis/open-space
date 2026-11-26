import type { FloorSlot } from "../domain/floor-slot";
import { buildFloorPlan, type PlanRoom } from "./floor-plan-view";
import { ambianceFloor } from "./office-options-view";

/**
 * Plan miniature de l'étage (SVG isométrique) : pièces à la couleur de leur ambiance, emplacements
 * libres en pointillés cliquables, choix courant plein indigo à contour blanc, portes jaunes vers les
 * pièces voisines. Le plan est un raccourci à la souris : il est masqué des lecteurs d'écran et
 * n'est pas dans l'ordre de tabulation ; le groupe de radios « Emplacement » en est l'équivalent clavier.
 */
export function FloorPlanMap({
  rooms,
  free,
  chosen,
  onChoose,
  disabled = false,
}: {
  rooms: readonly PlanRoom[];
  free: readonly FloorSlot[];
  chosen: FloorSlot | null;
  onChoose: (slot: FloorSlot) => void;
  disabled?: boolean;
}) {
  const plan = buildFloorPlan(rooms, free, chosen);
  const { minX, minY, width, height } = plan.viewBox;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox={`${minX} ${minY} ${width} ${height}`}
      className="mx-auto h-auto max-h-64 w-full"
      data-testid="floor-plan"
    >
      {plan.cells.map((cell) => {
        const key = `${cell.slot.x},${cell.slot.y}`;
        if (cell.kind === "room") {
          return (
            <polygon
              key={key}
              points={cell.points}
              fill={ambianceFloor(cell.ambiance!)}
              stroke="#2E2A45"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          );
        }
        const chosenCell = cell.kind === "chosen";
        return (
          <polygon
            key={key}
            data-testid={`plan-slot-${cell.slot.x}_${cell.slot.y}`}
            data-chosen={chosenCell ? "true" : undefined}
            points={cell.points}
            fill={chosenCell ? "#4F46E5" : "rgba(255,255,255,0.08)"}
            stroke={chosenCell ? "#ffffff" : "rgba(255,255,255,0.7)"}
            strokeWidth={chosenCell ? 3 : 2}
            strokeDasharray={chosenCell ? undefined : "5 4"}
            strokeLinejoin="round"
            className={disabled ? undefined : "cursor-pointer hover:fill-[rgba(255,255,255,0.22)]"}
            onClick={disabled ? undefined : () => onChoose(cell.slot)}
          />
        );
      })}
      {plan.doors.map((door, index) => (
        <line
          key={index}
          x1={door.from.x}
          y1={door.from.y}
          x2={door.to.x}
          y2={door.to.y}
          stroke="#FACC15"
          strokeWidth="6"
          strokeLinecap="round"
          pointerEvents="none"
        />
      ))}
    </svg>
  );
}
