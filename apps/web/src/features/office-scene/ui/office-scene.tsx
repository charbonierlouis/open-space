"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, type OrbitControlsChangeEvent } from "@react-three/drei";
import {
  computeCameraBounds,
  fitZoom,
  minZoomFor,
  orbitPosition,
  panCorrection,
  type CameraBounds,
} from "../domain/camera-bounds";
import type { RoomDimensions } from "../domain/room";
import { DEFAULT_SEATS } from "../domain/default-office";
import { computeOfficeLayout, type OfficeLayout } from "../domain/office-layout";
import { BoxInstances } from "./box-instances";
import { Room } from "./room";
import { buildWorkstationBoxes } from "./workstation-boxes";

const CAMERA_DISTANCE = 60;

/** Cadre la pièce dans la fenêtre au premier affichage seulement (le zoom ensuite est à l'utilisateur). */
function InitialFraming({ layout, bounds }: { layout: OfficeLayout; bounds: CameraBounds }) {
  const size = useThree((state) => state.size);
  const getState = useThree((state) => state.get);
  const framed = useRef(false);

  useLayoutEffect(() => {
    if (framed.current || size.width === 0 || size.height === 0) return;
    framed.current = true;
    const { camera, invalidate } = getState();
    camera.zoom = fitZoom(layout.room, size, bounds.zoom);
    camera.updateProjectionMatrix();
    invalidate();
  }, [layout, bounds, size, getState]);
  return null;
}

/** Ombres statiques : la carte d'ombres n'est recalculée qu'au changement de disposition. */
function StaticShadows({ layout }: { layout: OfficeLayout }) {
  const getState = useThree((state) => state.get);
  useEffect(() => {
    const { gl, invalidate } = getState();
    gl.shadowMap.autoUpdate = false;
    const refreshShadows = () => {
      gl.shadowMap.needsUpdate = true;
      invalidate();
    };
    refreshShadows();
    // Après une perte de contexte WebGL, la carte d'ombres est vide : on la recalcule.
    gl.domElement.addEventListener("webglcontextrestored", refreshShadows);
    return () => {
      gl.domElement.removeEventListener("webglcontextrestored", refreshShadows);
      gl.shadowMap.autoUpdate = true;
    };
  }, [getState, layout]);
  return null;
}

function CameraRig({ bounds, room }: { bounds: CameraBounds; room: RoomDimensions }) {
  const { zoom, pan, azimuth, polar } = bounds;
  const size = useThree((state) => state.size);
  // Zoom minimal dérivé de la fenêtre : la pièce entière doit rester visible en dézoomant.
  const minZoom = minZoomFor(room, size, zoom);
  // Le pan est borné à la pièce : on applique à la cible et à la caméra le même décalage.
  const keepInsideRoom = (event?: OrbitControlsChangeEvent) => {
    const controls = event?.target;
    if (!controls) return;
    const { target, object } = controls;
    const { dx, dz } = panCorrection(target, pan);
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
      minZoom={minZoom}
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
  const layout = useMemo(() => computeOfficeLayout({ seats: DEFAULT_SEATS }), []);
  const boxes = useMemo(() => buildWorkstationBoxes(layout.workstations), [layout]);
  const bounds = useMemo(() => computeCameraBounds(layout.room), [layout]);
  const { azimuth, polar, zoom } = bounds;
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
      <InitialFraming layout={layout} bounds={bounds} />
      <CameraRig bounds={bounds} room={layout.room} />
    </Canvas>
  );
}
