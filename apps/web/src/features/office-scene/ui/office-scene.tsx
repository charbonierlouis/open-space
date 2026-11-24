"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three/examples/jsm/controls/OrbitControls.js";
import { clampToRange, fitZoom, orbitPosition } from "../domain/camera-bounds";
import { DEFAULT_OFFICE } from "../domain/default-office";
import { computeOfficeLayout, type OfficeLayout } from "../domain/office-layout";
import { BoxInstances } from "./box-instances";
import { Room } from "./room";
import { buildWorkstationBoxes } from "./workstation-boxes";

const CAMERA_DISTANCE = 60;

/** Cadre la pièce dans la fenêtre au premier affichage seulement (le zoom ensuite est à l'utilisateur). */
function InitialFraming({ layout }: { layout: OfficeLayout }) {
  const size = useThree((state) => state.size);
  const getState = useThree((state) => state.get);
  const framed = useRef(false);

  useLayoutEffect(() => {
    if (framed.current || size.width === 0 || size.height === 0) return;
    framed.current = true;
    const { camera, invalidate } = getState();
    camera.zoom = fitZoom(layout.room, size, layout.camera.zoom);
    camera.updateProjectionMatrix();
    invalidate();
  }, [layout, size, getState]);
  return null;
}

/** Ombres statiques : la carte d'ombres n'est recalculée qu'au changement de disposition. */
function StaticShadows({ layout }: { layout: OfficeLayout }) {
  const getState = useThree((state) => state.get);
  useEffect(() => {
    const { gl, invalidate } = getState();
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    invalidate();
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [getState, layout]);
  return null;
}

function CameraRig({ layout }: { layout: OfficeLayout }) {
  const { zoom, pan, azimuth, polar } = layout.camera;
  // Le pan est borné à la pièce : on ramène cible et caméra du même décalage (la vue ne tourne pas).
  const keepInsideRoom = (event?: { target: unknown }) => {
    const controls = event?.target as OrbitControlsImpl | undefined;
    if (!controls) return;
    const { target, object } = controls;
    const dx = clampToRange(target.x, pan.minX, pan.maxX) - target.x;
    const dz = clampToRange(target.z, pan.minZ, pan.maxZ) - target.z;
    if (dx === 0 && dz === 0) return;
    target.x += dx;
    target.z += dz;
    object.position.x += dx;
    object.position.z += dz;
  };

  return (
    <OrbitControls
      makeDefault
      enablePan
      screenSpacePanning={false}
      enableRotate
      minZoom={zoom.min}
      maxZoom={zoom.max}
      minAzimuthAngle={azimuth.min}
      maxAzimuthAngle={azimuth.max}
      minPolarAngle={polar.min}
      maxPolarAngle={polar.max}
      onChange={keepInsideRoom}
    />
  );
}

/**
 * Scène 3D du bureau : caméra orthographique isométrique, lumières douces, ombres.
 *
 * `frameloop="demand"` : la scène est statique (aucune animation pour l'instant), on ne rend une
 * image que sur interaction (pan, zoom, rotation) ou redimensionnement, ce qui ménage la batterie
 * et libère le GPU. À passer en `always` quand les agents s'animeront.
 */
export function OfficeScene() {
  const layout = useMemo(() => computeOfficeLayout(DEFAULT_OFFICE), []);
  const boxes = useMemo(() => buildWorkstationBoxes(layout.workstations), [layout]);
  const { azimuth, polar, zoom } = layout.camera;
  const cameraPosition = useMemo(
    () => orbitPosition(azimuth.default, polar.default, CAMERA_DISTANCE),
    [azimuth.default, polar.default],
  );
  const shadowExtent = Math.max(layout.room.width, layout.room.depth);

  return (
    <Canvas
      orthographic
      frameloop="demand"
      shadows="percentage"
      dpr={[1, 2]}
      camera={{ position: cameraPosition, zoom: zoom.default, near: 0.1, far: 200 }}
    >
      <color attach="background" args={["#e9e4d9"]} />
      <hemisphereLight args={["#ffffff", "#b8ad98", 1.1]} />
      <directionalLight
        position={[10, 16, 8]}
        intensity={1.9}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
        shadow-camera-near={1}
        shadow-camera-far={50}
        shadow-bias={-0.0005}
        shadow-normalBias={0.03}
      />
      <Room room={layout.room} />
      <BoxInstances boxes={boxes} />
      <StaticShadows layout={layout} />
      <InitialFraming layout={layout} />
      <CameraRig layout={layout} />
    </Canvas>
  );
}
