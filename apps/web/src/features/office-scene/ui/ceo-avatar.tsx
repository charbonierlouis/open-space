"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BoxGeometry,
  BufferAttribute,
  Color,
  CylinderGeometry,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  type BufferGeometry,
  type Group,
  type Mesh,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ceoScreenCaption } from "../domain/ceo-screen";
import {
  ceoBubbleText,
  ceoFrozenSeconds,
  ceoStageNeedsFrames,
  computeCeoPose,
  createCeoPose,
  findGestureTarget,
  gestureYawFor,
  type CeoStage,
} from "../domain/ceo-stage";
import { roomFurnitureOf } from "../domain/ceo-office";
import { placeCharacters, type PlacedCharacter } from "../domain/characters";
import type { FloorPlan } from "../domain/floor-plan";
import { CEO_NECK, CEO_SHOULDERS, ceoCharacterParts } from "./character-primitives";
import type { LocalPart, Shape } from "./primitives";
import { prefersReducedMotion } from "./reduced-motion";
import { RoomLabel } from "./room-label";

/** Hauteur de la bulle au-dessus des hanches du CEO assis. */
const BUBBLE_ELEVATION = 1.55;
/** Hauteur du diamant posé au-dessus du bureau de l'agent choisi. */
const MARKER_ELEVATION = 2.3;

type Offset = [number, number, number];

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
function mergeParts(parts: readonly LocalPart[], pivot: Offset): BufferGeometry {
  const color = new Color();
  const geometries = parts.map((part) => {
    const geometry = unitGeometry(part.shape ?? "box");
    geometry.scale(...part.size);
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

/**
 * Le CEO, dessiné à part des instances partagées : ses pièces mobiles (tête, bras, document) sont
 * des groupes dont la rotation est écrite dans `useFrame` à partir de `computeCeoPose` (aucune
 * allocation par image). Repos et lecture sont des poses figées (une image, puis plus rien) ; seul le
 * geste, de quelques secondes, demande des images en continu. « Moins de mouvement » : toutes les poses
 * sont figées. Pas d'ombre portée : la carte d'ombres est statique (`autoUpdate = false`).
 */
function CeoAvatar({
  character,
  stage,
  gestureYaw,
}: {
  character: PlacedCharacter;
  stage: CeoStage;
  gestureYaw: number;
}) {
  const invalidate = useThree((state) => state.invalidate);
  // Un maillage fusionné (couleurs par sommet) par pièce mobile : le CEO coûte quelques appels de
  // dessin au lieu d'un par morceau. Un seul matériau éclairé, partagé.
  const resources = useMemo(() => {
    const parts = ceoCharacterParts(character.hairColor);
    const isHead = (part: LocalPart) => part.part === "head" || part.part === "hair";
    const isArm = (side: "left" | "right") => (part: LocalPart) =>
      part.part.startsWith(`arm-${side}`);
    const fixed = (part: LocalPart) =>
      !isHead(part) && !isArm("left")(part) && !isArm("right")(part);
    return {
      body: mergeParts(parts.filter(fixed), [0, 0, 0]),
      head: mergeParts(parts.filter(isHead), CEO_NECK),
      armLeft: mergeParts(parts.filter(isArm("left")), CEO_SHOULDERS.left),
      armRight: mergeParts(parts.filter(isArm("right")), CEO_SHOULDERS.right),
      material: new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
      paperGeometry: new BoxGeometry(1, 1, 1),
      paperMaterial: new MeshBasicMaterial({ color: "#ffffff", toneMapped: false }),
    };
  }, [character.hairColor]);
  useEffect(
    () => () => {
      resources.body.dispose();
      resources.head.dispose();
      resources.armLeft.dispose();
      resources.armRight.dispose();
      resources.material.dispose();
      resources.paperGeometry.dispose();
      resources.paperMaterial.dispose();
    },
    [resources],
  );

  const body = useRef<Group>(null);
  const head = useRef<Group>(null);
  const armLeft = useRef<Group>(null);
  const armRight = useRef<Group>(null);
  const paper = useRef<Mesh>(null);
  const pose = useRef(createCeoPose());
  const stageRef = useRef(stage);
  const yawRef = useRef(gestureYaw);
  const clock = useRef({ mode: stage.mode, agent: "", since: 0, resting: false });
  const reducedMotion = useRef(false);
  useEffect(() => {
    reducedMotion.current = prefersReducedMotion();
  }, []);
  useEffect(() => {
    stageRef.current = stage;
    yawRef.current = gestureYaw;
    invalidate();
  }, [stage, gestureYaw, invalidate]);

  useFrame((state) => {
    const current = stageRef.current;
    const timing = clock.current;
    const agent = current.mode === "delegating" ? current.agentId : "";
    if (current.mode !== timing.mode || agent !== timing.agent) {
      timing.mode = current.mode;
      timing.agent = agent;
      timing.since = state.clock.elapsedTime;
      timing.resting = false;
    }
    // Pose figée déjà posée : rien à redessiner, la scène n'a pas à redemander d'image.
    if (timing.resting) return;
    const animated = ceoStageNeedsFrames(current) && !reducedMotion.current;
    const next = computeCeoPose(
      pose.current,
      current,
      reducedMotion.current ? ceoFrozenSeconds(current) : state.clock.elapsedTime - timing.since,
      yawRef.current,
    );
    if (body.current) body.current.rotation.y = next.yaw;
    if (head.current) head.current.rotation.x = -next.headPitch;
    if (armLeft.current) armLeft.current.rotation.x = next.armLeftPitch;
    if (armRight.current) armRight.current.rotation.x = next.armRightPitch;
    if (paper.current) paper.current.visible = next.paper;
    // La image courante affiche cette pose ; seul un geste animé en réclame d'autres.
    if (animated) state.invalidate();
    else timing.resting = true;
  });

  const { material } = resources;
  return (
    <group
      position={[character.pivot.x, character.pivot.y, character.pivot.z]}
      rotation={[0, character.rotationY, 0]}
    >
      <group ref={body}>
        <mesh geometry={resources.body} material={material} />
        <group ref={head} position={CEO_NECK}>
          <mesh geometry={resources.head} material={material} />
        </group>
        <group ref={armLeft} position={CEO_SHOULDERS.left}>
          <mesh geometry={resources.armLeft} material={material} />
        </group>
        <group ref={armRight} position={CEO_SHOULDERS.right}>
          <mesh geometry={resources.armRight} material={material} />
        </group>
        {/* Le document que le CEO lit en réfléchissant, tenu à deux mains devant lui. */}
        <mesh
          ref={paper}
          visible={false}
          geometry={resources.paperGeometry}
          material={resources.paperMaterial}
          position={[0, 0.62, -0.46]}
          rotation={[-0.45, 0, 0]}
          scale={[0.36, 0.02, 0.28]}
        />
      </group>
    </group>
  );
}

/** Diamant doré qui rebondit au-dessus du bureau de l'agent à qui le CEO confie la tâche. */
function TargetMarker({ x, z }: { x: number; z: number }) {
  const group = useRef<Group>(null);
  const shared = useMemo(
    () => ({
      geometry: new BoxGeometry(0.5, 0.5, 0.5),
      material: new MeshBasicMaterial({ color: "#ffd54a", toneMapped: false }),
    }),
    [],
  );
  useEffect(
    () => () => {
      shared.geometry.dispose();
      shared.material.dispose();
    },
    [shared],
  );
  const frozen = useMemo(() => prefersReducedMotion(), []);
  // Il demande lui-même ses images (`frameloop="demand"`), sans dépendre de celles de l'avatar ;
  // « moins de mouvement » : immobile.
  useFrame((state) => {
    if (!group.current || frozen) return;
    group.current.position.y = MARKER_ELEVATION + 0.15 * Math.sin(state.clock.elapsedTime * 6);
    group.current.rotation.y = state.clock.elapsedTime * 2;
    state.invalidate();
  });
  return (
    <group ref={group} position={[x, MARKER_ELEVATION, z]}>
      {/* Un cube posé sur la pointe : un diamant lumineux. */}
      <mesh
        geometry={shared.geometry}
        material={shared.material}
        rotation={[Math.PI / 4, 0, Math.PI / 4]}
      />
    </group>
  );
}

/**
 * Le CEO animé (#89) : l'avatar, la bulle « Le CEO réfléchit… » / « Tâche confiée ! » au-dessus de
 * lui, le diamant au-dessus du bureau choisi, et la légende de l'écran mural quand la pièce est
 * ciblée. Absent sans bureau du CEO dans le plan.
 */
export function CeoStageLayer({
  plan,
  stage,
  distributedToday,
  focused,
}: {
  plan: FloorPlan;
  stage: CeoStage;
  distributedToday: number;
  focused: boolean;
}) {
  const room = plan.rooms.find((candidate) => candidate.kind === "ceo");
  const character = room ? placeCharacters(room.workstations).find((c) => c.ceo) : undefined;
  if (!room || !character) return null;
  const target = stage.mode === "delegating" ? findGestureTarget(plan, stage.agentId) : null;
  const gestureYaw = gestureYawFor(character, target);
  const screen = roomFurnitureOf(room).find(
    (item) => item.kind === "wall-screen" || item.kind === "standing-screen",
  );
  const bubble = ceoBubbleText(stage);
  return (
    <>
      <CeoAvatar character={character} stage={stage} gestureYaw={gestureYaw} />
      {bubble !== null && (
        <RoomLabel
          text={bubble}
          position={[character.pivot.x, character.pivot.y + BUBBLE_ELEVATION, character.pivot.z]}
        />
      )}
      {target && <TargetMarker x={target.x} z={target.z} />}
      {focused && (
        <RoomLabel
          text={ceoScreenCaption(distributedToday)}
          position={[room.center.x + (screen?.x ?? 0) + 0.4, 3.0, room.center.z + (screen?.z ?? 0)]}
        />
      )}
    </>
  );
}
