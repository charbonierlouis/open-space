/** Géométrie unité d'une pièce : pavé, sphère (Ø 1), demi-sphère (base plane en bas) ou cylindre (Ø 1). */
export type Shape = "box" | "sphere" | "hemisphere" | "cylinder";

/**
 * Pièce de décor ou de personnage : une forme unité mise à l'échelle (`size`), colorée, posée dans le
 * repère de la scène. Toutes les pièces de même forme et même matériau partagent un `InstancedMesh`.
 * `emissive` : matériau non éclairé (écrans, néons, verre, tirets) ; `owner` : le personnage auquel
 * appartient la pièce (instances contiguës, pour les animations de #8).
 */
export interface Primitive {
  part: string;
  shape: Shape;
  emissive: boolean;
  /** Centre de la boîte englobante dans le repère de la scène. */
  position: [number, number, number];
  rotationY: number;
  /** Dimensions `[x, y, z]` avant rotation. */
  size: [number, number, number];
  color: string;
  owner?: string;
}

/** Pièce décrite dans le repère de son objet (poste, meuble, personnage). */
export interface LocalPart {
  part: string;
  shape?: Shape;
  emissive?: boolean;
  /** Décalage du centre dans le repère de l'objet (y vers le haut, avant = -Z). */
  offset: [number, number, number];
  size: [number, number, number];
  color: string;
  /** Inclinaison propre (radians, X puis Y) : lue par les personnages seulement. */
  rotation?: { x: number; y: number };
}

/** Décalage local → repère de la scène, rotation autour de Y comprise (sens de Three). */
export function toWorld(
  origin: { x: number; z: number; y?: number },
  rotationY: number,
  [ox, oy, oz]: [number, number, number],
): [number, number, number] {
  const cos = Math.cos(rotationY);
  const sin = Math.sin(rotationY);
  return [origin.x + ox * cos + oz * sin, (origin.y ?? 0) + oy, origin.z - ox * sin + oz * cos];
}

/** Pose des pièces locales dans la scène. */
export function placeParts(
  origin: { x: number; z: number; y?: number },
  rotationY: number,
  parts: readonly LocalPart[],
  owner?: string,
): Primitive[] {
  return parts.map(({ part, shape = "box", emissive = false, offset, size, color }): Primitive => ({
    part,
    shape,
    emissive,
    position: toWorld(origin, rotationY, offset),
    rotationY,
    size,
    color,
    ...(owner === undefined ? {} : { owner }),
  }));
}

export interface PrimitiveGroup {
  shape: Shape;
  emissive: boolean;
  items: Primitive[];
}

/** Regroupe par forme et matériau (ordre de première apparition) : un `InstancedMesh` par groupe. */
export function groupPrimitives(primitives: readonly Primitive[]): PrimitiveGroup[] {
  const groups = new Map<string, PrimitiveGroup>();
  for (const primitive of primitives) {
    const key = `${primitive.shape}:${primitive.emissive}`;
    let group = groups.get(key);
    if (!group) {
      group = { shape: primitive.shape, emissive: primitive.emissive, items: [] };
      groups.set(key, group);
    }
    group.items.push(primitive);
  }
  return [...groups.values()];
}

/** Éclaircit (`factor` > 1) ou assombrit (< 1) une couleur `#rrggbb`. */
export function shade(hex: string, factor: number): string {
  const n = parseInt(hex.slice(1), 16);
  const channel = (shift: number) =>
    Math.min(255, Math.max(0, Math.round(((n >> shift) & 255) * factor)));
  return `#${[16, 8, 0].map((shift) => channel(shift).toString(16).padStart(2, "0")).join("")}`;
}
