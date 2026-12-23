import {
  BoxGeometry,
  BufferAttribute,
  Color,
  CylinderGeometry,
  SphereGeometry,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { LocalPart, Shape } from "./primitives";

export type Offset = [number, number, number];

/** Forme unité de chaque pièce du personnage (celle de `PrimitiveInstances`). */
function unitGeometry(shape: Shape): BufferGeometry {
  switch (shape) {
    case "sphere":
      return new SphereGeometry(0.5, 14, 10);
    case "hemisphere": {
      const geometry = new SphereGeometry(0.5, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      geometry.translate(0, -0.25, 0);
      geometry.scale(1, 2, 1);
      return geometry;
    }
    case "cylinder":
      return new CylinderGeometry(0.5, 0.5, 1, 14);
    case "box":
      return new BoxGeometry(1, 1, 1);
  }
}

/**
 * Fusionne des pièces en une seule géométrie (couleur par sommet), dans le repère d'un pivot : les
 * décalages des pièces, donnés dans le repère du personnage, sont ramenés à `pivot`.
 */
export function mergeParts(parts: readonly LocalPart[], pivot: Offset): BufferGeometry {
  const color = new Color();
  const geometries = parts.map((part) => {
    const geometry = unitGeometry(part.shape ?? "box");
    geometry.scale(...part.size);
    // Même ordre qu'un Euler XYZ de Three (Rx · Ry) : Y d'abord, puis X.
    if (part.rotation) geometry.rotateY(part.rotation.y).rotateX(part.rotation.x);
    geometry.translate(
      part.offset[0] - pivot[0],
      part.offset[1] - pivot[1],
      part.offset[2] - pivot[2],
    );
    color.set(part.color);
    const count = geometry.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) color.toArray(colors, i * 3);
    geometry.setAttribute("color", new BufferAttribute(colors, 3));
    return geometry;
  });
  const merged = mergeGeometries(geometries)!;
  for (const geometry of geometries) geometry.dispose();
  return merged;
}
