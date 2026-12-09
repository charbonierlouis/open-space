"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  type BufferGeometry,
} from "three";
import { groupPrimitives, type Primitive, type PrimitiveGroup, type Shape } from "./primitives";

// Objets de travail réutilisés : aucune allocation par instance ni par image.
const scratchObject = new Object3D();
const scratchColor = new Color();

/** Géométries unité, créées une fois pour toutes (jamais à chaque rendu). */
const GEOMETRIES: Record<Shape, () => BufferGeometry> = {
  box: () => new BoxGeometry(1, 1, 1),
  sphere: () => new SphereGeometry(0.5, 14, 10),
  // Demi-sphère (dôme) : boîte englobante unité, base plane en bas.
  hemisphere: () => {
    const geometry = new SphereGeometry(0.5, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    geometry.translate(0, -0.25, 0);
    geometry.scale(1, 2, 1);
    return geometry;
  },
  cylinder: () => new CylinderGeometry(0.5, 0.5, 1, 14),
};

/** Une géométrie par forme, un matériau éclairé et un matériau émissif : partagés par tous les groupes. */
export function useSharedResources() {
  const resources = useMemo(() => {
    const geometries = Object.fromEntries(
      (Object.keys(GEOMETRIES) as Shape[]).map((shape) => [shape, GEOMETRIES[shape]()]),
    ) as Record<Shape, BufferGeometry>;
    return {
      geometries,
      lit: new MeshStandardMaterial({ roughness: 0.85, metalness: 0 }),
      emissive: new MeshBasicMaterial({ toneMapped: false }),
    };
  }, []);
  // Libérés au démontage (R3F ne libère pas les ressources passées en `args`).
  useEffect(
    () => () => {
      for (const geometry of Object.values(resources.geometries)) geometry.dispose();
      resources.lit.dispose();
      resources.emissive.dispose();
    },
    [resources],
  );
  return resources;
}

interface GroupProps {
  group: PrimitiveGroup;
  geometry: BufferGeometry;
  material: MeshStandardMaterial | MeshBasicMaterial;
}

/**
 * Un `InstancedMesh` pour toutes les pièces d'une même forme et d'un même matériau (un draw call,
 * une couleur par instance). Les matrices ne sont écrites qu'au changement de données ; rien ne
 * tourne dans `useFrame`. Les pièces émissives (écrans, néons, verre) ne projettent pas d'ombre.
 */
function InstancedGroup({ group, geometry, material }: GroupProps) {
  const meshRef = useRef<InstancedMesh>(null);
  const invalidate = useThree((state) => state.invalidate);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    group.items.forEach((item, index) => {
      scratchObject.position.set(...item.position);
      scratchObject.rotation.set(0, item.rotationY, 0);
      scratchObject.scale.set(...item.size);
      scratchObject.updateMatrix();
      mesh.setMatrixAt(index, scratchObject.matrix);
      mesh.setColorAt(index, scratchColor.set(item.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    invalidate();
  }, [group, invalidate]);

  return (
    <instancedMesh
      // Le nombre d'instances fixe la taille des tampons : un autre nombre, un autre maillage.
      key={group.items.length}
      ref={meshRef}
      args={[geometry, material, group.items.length]}
      castShadow={!group.emissive}
      receiveShadow={!group.emissive}
      frustumCulled={false}
    />
  );
}

/** Toutes les pièces de la scène, regroupées par forme et matériau (au plus 4 formes × 2 matériaux). */
export function PrimitiveInstances({ primitives }: { primitives: readonly Primitive[] }) {
  const resources = useSharedResources();
  const groups = useMemo(() => groupPrimitives(primitives), [primitives]);
  return (
    <>
      {groups.map((group) => (
        <InstancedGroup
          key={`${group.shape}:${group.emissive}`}
          group={group}
          geometry={resources.geometries[group.shape]}
          material={group.emissive ? resources.emissive : resources.lit}
        />
      ))}
    </>
  );
}
