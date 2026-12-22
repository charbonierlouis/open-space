"use client";

import { useEffect, useRef, useState } from "react";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import { STANDING_HIP_Y } from "../domain/break-trip";
import { CELL_WIDTH } from "../domain/building-grid";
import { hasPriorityTarget, isClickWithoutDrag } from "../domain/click";
import type { FreeCell, PlacedRoom } from "../domain/floor-plan";
import type { AgentBubble, RoomBadge } from "../domain/agent-bubble";
import type { HitVolume } from "../domain/characters";
import {
  ACTION_LABEL_SCALE,
  actionLabelMode,
  estimateLabelWidthPx,
  roomLabelDisplay,
  roomLabelElevation,
} from "../domain/room-label";
import { SCREEN_SHARE_HEAD_CLEARANCE } from "../domain/screen-share";
import { RoomLabel, type LabelStyle } from "./room-label";

/** Texte du bouton posé sur un emplacement libre. */
export const NEW_ROOM_LABEL = "+ Nouvelle pièce ici";
/** Largeur à l'écran du bouton « texte complet » (celle qui doit tenir dans la cellule projetée). */
const NEW_ROOM_LABEL_WIDTH_PX = estimateLabelWidthPx(NEW_ROOM_LABEL) * ACTION_LABEL_SCALE;
/** Hauteur du bouton : au ras du sol. */
const BUTTON_ELEVATION = 0.15;
/** Retrait du bouton depuis le bord nord de la cellule (au centre-nord, sous les étiquettes voisines). */
const BUTTON_NORTH_INSET = 1.4;
/** Hauteur de la zone cliquable d'une cellule libre : basse, pour ne pas déborder sur la pièce derrière. */
const FREE_CELL_HIT_HEIGHT = 0.3;

/**
 * Curseur « main » au survol d'une zone cliquable de la scène, remis à zéro quand le survol finit ou
 * quand la zone disparaît pendant le survol (pièce fermée, emplacement pris).
 */
function useCanvasCursor() {
  const canvas = useRef<HTMLElement | null>(null);
  useEffect(
    () => () => {
      canvas.current?.style.removeProperty("cursor");
    },
    [],
  );
  return (event: ThreeEvent<PointerEvent>, cursor: string) => {
    canvas.current = event.nativeEvent.target as HTMLElement | null;
    canvas.current?.style.setProperty("cursor", cursor);
  };
}

/**
 * Handlers d'une zone cliquable : R3F appelle `onClick` même après un glissement, on ignore donc un
 * déplacement du pointeur de plus de `CLICK_MAX_DELTA_PX`.
 */
/**
 * Une zone non prioritaire laisse passer l'évènement quand un élément prioritaire est aussi sous le
 * pointeur (sans `stopPropagation`, R3F le transmet à l'impact suivant).
 */
function yieldsTo(event: ThreeEvent<MouseEvent | PointerEvent>): boolean {
  return (
    !hasPriorityTarget([{ object: event.eventObject }]) && hasPriorityTarget(event.intersections)
  );
}

function useClickable(
  onActivate: (() => void) | undefined,
  onHoverChange?: (hovered: boolean) => void,
) {
  const setCursor = useCanvasCursor();
  if (!onActivate) return {};
  return {
    onClick: (event: ThreeEvent<MouseEvent>) => {
      if (yieldsTo(event)) return;
      event.stopPropagation();
      if (isClickWithoutDrag(event.delta)) onActivate();
    },
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      if (yieldsTo(event)) return;
      event.stopPropagation();
      setCursor(event, "pointer");
      onHoverChange?.(true);
    },
    onPointerOut: (event: ThreeEvent<PointerEvent>) => {
      setCursor(event, "");
      onHoverChange?.(false);
    },
  };
}

interface PlacedRoomViewProps {
  room: PlacedRoom;
  focused: boolean;
  /** Zoom (seuil) courant : choisit l'étiquette complète, courte ou masquée. */
  zoom: number;
  /** Absent : pièce non sélectionnable (bureau par défaut). */
  onSelect?: () => void;
}

/**
 * Une pièce posée sur l'étage. Le sol, les murs et le mobilier sont instanciés ailleurs
 * (`PrimitiveInstances`) ; la pièce ne porte que sa zone cliquable (un volume invisible, jamais
 * dessiné) et son étiquette au-dessus des murs, à l'arrière de la cellule : « Nom · n/m », le nom
 * seul si la cellule est trop étroite à l'écran, rien si même un nom court ne tient (le sprite n'est
 * alors pas monté : un sprite masqué volerait les clics). Sans nom (bureau par défaut) : pas
 * d'étiquette.
 */
export function PlacedRoomView({ room, focused, zoom, onSelect }: PlacedRoomViewProps) {
  const clickable = useClickable(onSelect);
  const { width, depth, wallHeight } = room.room;
  const title =
    room.name.trim() === ""
      ? null
      : roomLabelDisplay({
          name: room.name,
          occupied: room.occupied,
          seats: room.seats,
          focused,
          zoom,
          // Le bureau du CEO n'a qu'un poste, le sien : « Bureau du CEO », sans décompte.
          // La salle de pause non plus : elle n'en a aucun (#250).
          showSeats: room.kind === "standard",
          widthScale: room.room.width / CELL_WIDTH,
        });
  return (
    <group position={[room.center.x, 0, room.center.z]} {...clickable}>
      {onSelect && (
        <mesh visible={false} position={[0, wallHeight / 2, 0]}>
          <boxGeometry args={[width, wallHeight, depth]} />
        </mesh>
      )}
      {title !== null && (
        <RoomLabel
          text={title}
          style={focused ? "focused" : "normal"}
          position={[0, roomLabelElevation(wallHeight), -depth / 2]}
        />
      )}
    </group>
  );
}

/**
 * Emplacement libre : la cellule en pointillés est dessinée par les pièces instanciées ; ici, sa zone
 * cliquable et son bouton. Par défaut une pastille ronde « + » compacte, au ras du sol au
 * centre-nord de la cellule ; le texte « + Nouvelle pièce ici » au survol ou quand il tient dans la
 * cellule projetée. Le bouton est une étiquette de la scène (comme celle des pièces) et non un
 * `Html` de drei, écarté depuis #14 (démontage de racine React en rendu).
 */
export function FreeCellView({
  cell,
  room,
  zoom,
  onCreate,
}: {
  cell: FreeCell;
  room: PlacedRoom["room"];
  /** Zoom (seuil) courant. */
  zoom: number;
  onCreate: () => void;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const [hovered, setHovered] = useState(false);
  const clickable = useClickable(onCreate, (next) => {
    setHovered(next);
    invalidate();
  });
  const mode = actionLabelMode({ zoom, hovered, labelWidthPx: NEW_ROOM_LABEL_WIDTH_PX });
  return (
    <group position={[cell.center.x, 0, cell.center.z]} {...clickable}>
      <mesh visible={false} position={[0, FREE_CELL_HIT_HEIGHT / 2, 0]}>
        <boxGeometry args={[room.width, FREE_CELL_HIT_HEIGHT, room.depth]} />
      </mesh>
      <RoomLabel
        text={mode === "full" ? NEW_ROOM_LABEL : "+"}
        style={mode === "full" ? "action" : "action-compact"}
        position={[0, BUTTON_ELEVATION, -room.depth / 2 + BUTTON_NORTH_INSET]}
      />
    </group>
  );
}

/** Zone cliquable d'une bulle (volume invisible autour d'elle). */
const BUBBLE_HIT = 0.8;

/**
 * Bulle au-dessus de la tête d'un agent : l'indicateur d'écran partagé (#121) ou l'action courante
 * (#8), en texte complet ou réduite à son picto. Un clic sélectionne l'agent (ouvre son panneau). Elle
 * est à l'intérieur du volume cliquable de la pièce : `clickPriority` fait céder la pièce.
 */
export function AgentBubbleView({
  bubble,
  mode,
  onSelect,
}: {
  bubble: AgentBubble;
  mode: "full" | "icon";
  onSelect: () => void;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const clickable = useClickable(onSelect, () => invalidate());
  const style: LabelStyle =
    bubble.kind === "screen-share"
      ? "action"
      : mode === "icon"
        ? `bubble-icon-${bubble.tone}`
        : `bubble-${bubble.tone}`;
  return (
    <group
      position={[bubble.position.x, 0, bubble.position.z]}
      userData={{ clickPriority: true }}
      {...clickable}
    >
      <mesh visible={false} position={[0, bubble.elevation, 0]}>
        <boxGeometry args={[BUBBLE_HIT, BUBBLE_HIT, BUBBLE_HIT]} />
      </mesh>
      <RoomLabel
        text={mode === "icon" && bubble.kind === "activity" ? bubble.icon : bubble.label}
        style={style}
        position={[0, bubble.elevation, 0]}
      />
    </group>
  );
}

/** Hauteur de la bulle de discussion : au-dessus de la tête des deux agents debout. */
const CHAT_ELEVATION = STANDING_HIP_Y + SCREEN_SHARE_HEAD_CLEARANCE;

/** Bulle d'icônes de deux agents qui discutent (#249) : décorative, sans texte ni clic. */
export function ChatBubbleView({ x, z }: { x: number; z: number }) {
  return <RoomLabel text="•••" style="chat" position={[x, CHAT_ELEVATION, z]} />;
}

/**
 * Zone cliquable d'un agent (#8) : un clic le sélectionne (ouvre son panneau). Elle prime sur la
 * pièce (`clickPriority`), comme les bulles.
 */
export function AgentHitZone({ volume, onSelect }: { volume: HitVolume; onSelect: () => void }) {
  const clickable = useClickable(onSelect);
  return (
    <group userData={{ clickPriority: true }} {...clickable}>
      <mesh visible={false} position={[volume.center.x, volume.center.y, volume.center.z]}>
        <boxGeometry args={[volume.size.x, volume.size.y, volume.size.z]} />
      </mesh>
    </group>
  );
}

/**
 * Badge d'une pièce (#8) : quand les bulles de ses agents ne tiennent plus une à une (petit écran, vue
 * d'ensemble), un seul picto, avec le nombre d'agents. Un clic cible la pièce.
 */
export function RoomBadgeView({ badge, onSelect }: { badge: RoomBadge; onSelect: () => void }) {
  const invalidate = useThree((state) => state.invalidate);
  const clickable = useClickable(onSelect, () => invalidate());
  return (
    <group
      position={[badge.position.x, 0, badge.position.z]}
      userData={{ clickPriority: true }}
      {...clickable}
    >
      <mesh visible={false} position={[0, badge.elevation, 0]}>
        <boxGeometry args={[BUBBLE_HIT, BUBBLE_HIT, BUBBLE_HIT]} />
      </mesh>
      <RoomLabel
        text={badge.label}
        style={badge.count > 1 ? `bubble-${badge.tone}` : `bubble-icon-${badge.tone}`}
        position={[0, badge.elevation, 0]}
      />
    </group>
  );
}
