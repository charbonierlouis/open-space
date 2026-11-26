"use client";

import { useEffect, useRef } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { isClickWithoutDrag } from "../domain/click";
import type { FreeCell, PlacedRoom } from "../domain/floor-plan";
import { roomLabelElevation, roomTitle } from "../domain/room-label";
import { RoomLabel } from "./room-label";

/** Texte du bouton posé sur un emplacement libre. */
export const NEW_ROOM_LABEL = "+ Nouvelle pièce ici";
/**
 * Position du bouton dans la cellule libre : décalé vers +X, hors de la zone où tombent les
 * étiquettes des pièces voisines (elles sont posées en hauteur, au bord du fond de leur cellule, et
 * recouvriraient un bouton centré).
 */
const NEW_ROOM_BUTTON_POSITION: [number, number, number] = [3, 0.3, 0.5];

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
function useClickable(onActivate: (() => void) | undefined) {
  const setCursor = useCanvasCursor();
  if (!onActivate) return {};
  return {
    onClick: (event: ThreeEvent<MouseEvent>) => {
      event.stopPropagation();
      if (isClickWithoutDrag(event.delta)) onActivate();
    },
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      setCursor(event, "pointer");
    },
    onPointerOut: (event: ThreeEvent<PointerEvent>) => setCursor(event, ""),
  };
}

interface PlacedRoomViewProps {
  room: PlacedRoom;
  focused: boolean;
  /** Absent : pièce non sélectionnable (bureau par défaut). */
  onSelect?: () => void;
}

/**
 * Une pièce posée sur l'étage. Le sol, les murs et le mobilier sont instanciés ailleurs
 * (`PrimitiveInstances`) ; la pièce ne porte que sa zone cliquable (un volume invisible, jamais
 * dessiné) et son étiquette « Nom · n/m » au-dessus des murs, à l'arrière de la cellule. Sans nom
 * (bureau par défaut) : pas d'étiquette.
 */
export function PlacedRoomView({ room, focused, onSelect }: PlacedRoomViewProps) {
  const clickable = useClickable(onSelect);
  const { width, depth, wallHeight } = room.room;
  return (
    <group position={[room.center.x, 0, room.center.z]} {...clickable}>
      {onSelect && (
        <mesh visible={false} position={[0, wallHeight / 2, 0]}>
          <boxGeometry args={[width, wallHeight, depth]} />
        </mesh>
      )}
      {room.name.trim() !== "" && (
        <RoomLabel
          text={roomTitle(room.name, room.occupied, room.seats)}
          style={focused ? "focused" : "normal"}
          position={[0, roomLabelElevation(wallHeight), -depth / 2]}
        />
      )}
    </group>
  );
}

/**
 * Emplacement libre : la cellule en pointillés est dessinée par les pièces instanciées ; ici, sa zone
 * cliquable et le bouton « Nouvelle pièce ici ». Le bouton est une étiquette de la scène (comme celle
 * des pièces) et non un `Html` de drei, écarté depuis #14 (démontage de racine React en rendu).
 */
export function FreeCellView({
  cell,
  room,
  onCreate,
}: {
  cell: FreeCell;
  room: PlacedRoom["room"];
  onCreate: () => void;
}) {
  const clickable = useClickable(onCreate);
  return (
    <group position={[cell.center.x, 0, cell.center.z]} {...clickable}>
      <mesh visible={false} position={[0, 0.5, 0]}>
        <boxGeometry args={[room.width, 1, room.depth]} />
      </mesh>
      <RoomLabel text={NEW_ROOM_LABEL} style="action" position={NEW_ROOM_BUTTON_POSITION} />
    </group>
  );
}
