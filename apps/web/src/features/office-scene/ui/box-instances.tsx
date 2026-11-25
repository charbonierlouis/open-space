"use client";

import { useLayoutEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { Color, InstancedMesh, Object3D } from "three";
import type { BoxSpec } from "./workstation-boxes";

// Objets de travail réutilisés : aucune allocation par instance ni par image.
const scratchObject = new Object3D();
const scratchColor = new Color();

/**
 * Tous les pavés de mobilier en un seul `InstancedMesh` (un draw call, une couleur par instance).
 * Les matrices ne sont écrites qu'au changement de disposition ; rien ne tourne dans `useFrame`.
 */
export function BoxInstances({ boxes }: { boxes: readonly BoxSpec[] }) {
  const meshRef = useRef<InstancedMesh>(null);
  const invalidate = useThree((state) => state.invalidate);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    boxes.forEach((box, index) => {
      scratchObject.position.set(...box.position);
      scratchObject.rotation.set(0, box.rotationY, 0);
      scratchObject.scale.set(...box.size);
      scratchObject.updateMatrix();
      mesh.setMatrixAt(index, scratchObject.matrix);
      mesh.setColorAt(index, scratchColor.set(box.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    invalidate();
  }, [boxes, invalidate]);

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, boxes.length]}
      castShadow
      receiveShadow
      frustumCulled={false}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.85} metalness={0} />
    </instancedMesh>
  );
}
