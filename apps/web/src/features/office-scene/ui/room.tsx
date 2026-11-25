"use client";

import { useEffect, useRef } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { isClickWithoutDrag } from "../domain/click";
import { roomLabelElevation } from "../domain/room-label";
import type { RoomDimensions } from "../domain/room";
import { RoomLabel } from "./room-label";

const FLOOR_COLOR = "#d8d0c2";
const FOCUSED_FLOOR_COLOR = "#e0d6b8";
const WALL_COLOR = "#f0ebe1";
const WALL_THICKNESS = 0.15;
const FLOOR_THICKNESS = 0.2;

/** Sol et deux murs (fond et gauche) : la pièce est ouverte côté caméra, qui ne tourne que de ±45°. */
export function Room({ room, focused = false }: { room: RoomDimensions; focused?: boolean }) {
  const { width, depth, wallHeight } = room;
  return (
    <group>
      <mesh position={[0, -FLOOR_THICKNESS / 2, 0]} receiveShadow>
        <boxGeometry
          args={[width + 2 * WALL_THICKNESS, FLOOR_THICKNESS, depth + 2 * WALL_THICKNESS]}
        />
        <meshStandardMaterial
          color={focused ? FOCUSED_FLOOR_COLOR : FLOOR_COLOR}
          roughness={0.95}
        />
      </mesh>
      <mesh
        position={[0, wallHeight / 2, -depth / 2 - WALL_THICKNESS / 2]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[width + 2 * WALL_THICKNESS, wallHeight, WALL_THICKNESS]} />
        <meshStandardMaterial color={WALL_COLOR} roughness={0.9} />
      </mesh>
      <mesh
        position={[-width / 2 - WALL_THICKNESS / 2, wallHeight / 2, 0]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[WALL_THICKNESS, wallHeight, depth]} />
        <meshStandardMaterial color={WALL_COLOR} roughness={0.9} />
      </mesh>
    </group>
  );
}

interface PlacedRoomViewProps {
  room: RoomDimensions;
  center: { x: number; z: number };
  /** Nom affiché au-dessus du mur du fond ; vide : pas d'étiquette. */
  name: string;
  focused: boolean;
  /** Absent : pièce non sélectionnable (bureau par défaut). */
  onSelect?: () => void;
}

/**
 * Une pièce posée sur l'étage : sol et murs, étiquette du nom, et, si elle est sélectionnable,
 * un clic (R3F appelle `onClick` même après un glissement : on ignore un déplacement du pointeur
 * de plus de `CLICK_MAX_DELTA_PX`) et le curseur « main », remis à zéro si la pièce disparaît
 * pendant le survol.
 */
export function PlacedRoomView({ room, center, name, focused, onSelect }: PlacedRoomViewProps) {
  const canvas = useRef<HTMLElement | null>(null);
  useEffect(
    () => () => {
      canvas.current?.style.removeProperty("cursor");
    },
    [],
  );
  const setCursor = (event: ThreeEvent<PointerEvent>, cursor: string) => {
    canvas.current = event.nativeEvent.target as HTMLElement | null;
    canvas.current?.style.setProperty("cursor", cursor);
  };
  return (
    <group
      position={[center.x, 0, center.z]}
      onClick={
        onSelect &&
        ((event) => {
          event.stopPropagation();
          if (isClickWithoutDrag(event.delta)) onSelect();
        })
      }
      onPointerOver={
        onSelect &&
        ((event) => {
          event.stopPropagation();
          setCursor(event, "pointer");
        })
      }
      onPointerOut={onSelect && ((event) => setCursor(event, ""))}
    >
      <Room room={room} focused={focused} />
      {name.trim() !== "" && (
        <RoomLabel
          name={name}
          focused={focused}
          position={[0, roomLabelElevation(room.wallHeight), -room.depth / 2]}
        />
      )}
    </group>
  );
}
