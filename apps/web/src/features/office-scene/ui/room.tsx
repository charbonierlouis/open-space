"use client";

import type { RoomDimensions } from "../domain/room";

const FLOOR_COLOR = "#d8d0c2";
const WALL_COLOR = "#f0ebe1";
const WALL_THICKNESS = 0.15;
const FLOOR_THICKNESS = 0.2;

/** Sol et deux murs (fond et gauche) : la pièce est ouverte côté caméra, qui ne tourne que de ±45°. */
export function Room({ room }: { room: RoomDimensions }) {
  const { width, depth, wallHeight } = room;
  return (
    <group>
      <mesh position={[0, -FLOOR_THICKNESS / 2, 0]} receiveShadow>
        <boxGeometry
          args={[width + 2 * WALL_THICKNESS, FLOOR_THICKNESS, depth + 2 * WALL_THICKNESS]}
        />
        <meshStandardMaterial color={FLOOR_COLOR} roughness={0.95} />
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
