import { describe, expect, it } from "vitest";
import {
  ISOMETRIC_AZIMUTH,
  ISOMETRIC_POLAR,
  MAX_AZIMUTH_DELTA,
  orbitPosition,
} from "./camera-bounds";
import { computeCameraClipping, MIN_CAMERA_DISTANCE } from "./camera-clipping";
import { computeFloorPlan, type OfficeRoomInput } from "./floor-plan";

/** Bureaux sur une grille carrée de cellules (étage compact). */
const offices = (count: number, seats: number): OfficeRoomInput[] => {
  const columns = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, i) => ({
    id: `o${i}`,
    name: `Bureau ${i}`,
    seats,
    slot: { x: i % columns, y: Math.floor(i / columns) },
    ambiance: "light_wood",
    occupants: [],
  }));
};

/** Profondeur de vue d'un point : distance le long de l'axe de visée, depuis la caméra. */
function viewDepth(
  point: [number, number, number],
  target: [number, number, number],
  distance: number,
  azimuth: number,
): number {
  const [ux, uy, uz] = orbitPosition(azimuth, ISOMETRIC_POLAR, 1);
  const camera = [target[0] + ux * distance, target[1] + uy * distance, target[2] + uz * distance];
  return (
    (point[0] - camera[0]!) * -ux + (point[1] - camera[1]!) * -uy + (point[2] - camera[2]!) * -uz
  );
}

describe("computeCameraClipping", () => {
  it.each([1, 4, 16, 64])(
    "%i bureaux : tout point de l'étage reste entre le plan proche et le plan lointain, cible n'importe où dans l'emprise et rotation permise",
    (count) => {
      const plan = computeFloorPlan(offices(count, 6));
      const { footprint } = plan;
      const wallHeight = plan.rooms[0]!.room.wallHeight;
      const { distance, near, far } = computeCameraClipping(footprint);
      expect(near).toBeGreaterThan(0);
      const xs = [footprint.minX, footprint.maxX];
      const zs = [footprint.minZ, footprint.maxZ];
      for (const azimuth of [
        ISOMETRIC_AZIMUTH - MAX_AZIMUTH_DELTA,
        ISOMETRIC_AZIMUTH,
        ISOMETRIC_AZIMUTH + MAX_AZIMUTH_DELTA,
      ]) {
        for (const tx of xs) {
          for (const tz of zs) {
            for (const px of xs) {
              for (const pz of zs) {
                for (const py of [0, wallHeight]) {
                  const depth = viewDepth([px, py, pz], [tx, 0, tz], distance, azimuth);
                  expect(depth).toBeGreaterThan(near);
                  expect(depth).toBeLessThan(far);
                }
              }
            }
          }
        }
      }
    },
  );

  it("grandit avec l'étage, sans passer sous la distance minimale d'une pièce seule", () => {
    const small = computeCameraClipping(computeFloorPlan(offices(1, 6)).footprint);
    const large = computeCameraClipping(computeFloorPlan(offices(64, 6)).footprint);
    expect(small.distance).toBeGreaterThanOrEqual(MIN_CAMERA_DISTANCE);
    expect(large.distance).toBeGreaterThan(small.distance);
    expect(large.far).toBeGreaterThan(small.far);
  });
});
