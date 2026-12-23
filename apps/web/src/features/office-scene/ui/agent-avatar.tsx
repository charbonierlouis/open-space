"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Color, type InstancedMesh } from "three";
import {
  advancePose,
  computeAgentPose,
  createAgentPose,
  createPoseMachine,
  poseKindFor,
  poseNeedsFrames,
  type AgentPose,
  type PoseMachine,
} from "../domain/agent-pose";
import type { AgentFlags, AgentLiveState } from "../domain/agent-bubble";
import { characterHitVolume, placeCharacters } from "../domain/characters";
import type { FloorPlan } from "../domain/floor-plan";
import { layoutAvatars, writePartMatrix } from "./avatar-matrices";
import type { AvatarPart } from "./character-primitives";
import { useSharedResources } from "./primitive-instances";
import { prefersReducedMotion, watchReducedMotion } from "./reduced-motion";
import { AgentHitZone } from "./room";

/** Cadence des images d'une pose animée (frappe, main levée) : modérée, la scène reste en `demand`. */
export const AVATAR_FRAME_MS = 1000 / 15;

/** Une pièce animée d'un avatar : sa place (groupe, instance) dans les maillages instanciés. */
interface DynamicSlot {
  group: number;
  instance: number;
  part: AvatarPart;
}

/** État d'animation d'un avatar : sa machine de pose, la pose affichée, et s'il est déjà posé (figé). */
interface Runtime {
  machine: PoseMachine;
  pose: AgentPose;
  resting: boolean;
}

const scratchColor = new Color();

/** Anneau au sol sous l'agent sélectionné (son panneau est ouvert). */
export function SelectionRing({ x, z }: { x: number; z: number }) {
  return (
    <mesh position={[x, 0.04, z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={5}>
      <ringGeometry args={[0.58, 0.72, 40]} />
      <meshBasicMaterial color="#4F46E5" toneMapped={false} />
    </mesh>
  );
}

/**
 * Les agents de l'étage (#8), tous dessinés par au plus 5 `InstancedMesh` (forme × matériau) : le nombre
 * d'appels de dessin ne dépend pas du nombre d'agents. Chaque pièce d'avatar (corps, tête, bras,
 * accessoires de pose) est une instance dont la matrice `pivot × cap × articulation × pose × pièce` est
 * calculée par `writePartMatrix`. Seules les instances d'un avatar dont la pose bouge sont réécrites
 * dans `useFrame` (aucun `setState`, aucune allocation) ; les poses figées (repos, lecture, réflexion,
 * fin, erreur) ne coûtent plus rien une fois posées. Les images sont demandées à `AVATAR_FRAME_MS` par un
 * minuteur partagé ; « moins de mouvement » (suivi en direct) fige toutes les poses.
 *
 * Choix : `InstancedMesh` plutôt que `BatchedMesh` : aucun besoin de géométries différentes (formes unité
 * de la scène, déjà partagées par `PrimitiveInstances`), pas de dépendance à `WEBGL_multi_draw`, repli
 * inutile ; la couleur est par instance. Le lancer de rayon ignore ces maillages (aucun gestionnaire
 * d'évènement) : le clic passe par les zones invisibles `AgentHitZone`.
 *
 * Ombres : les pièces éclairées projettent dans la carte d'ombres statique, recalculée quand une pose se
 * pose (fin de fusion, pose figée), pas à chaque image d'une pose animée.
 */
export function AgentAvatarLayer({
  plan,
  activities,
  flags,
  selectedAgentId,
  onSelectAgent,
}: {
  plan: FloorPlan;
  activities: Readonly<Record<string, AgentLiveState | undefined>>;
  /** États tirés des tâches (ceux des pastilles) : seul « En pause » change l'attitude. */
  flags: Readonly<Record<string, AgentFlags | undefined>>;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const getState = useThree((state) => state.get);
  const resources = useSharedResources();
  const characters = useMemo(
    () => plan.rooms.flatMap((room) => placeCharacters(room.workstations)).filter((c) => !c.ceo),
    [plan],
  );
  const groups = useMemo(() => layoutAvatars(characters), [characters]);
  // Les pièces animées de chaque agent (tête, bras, accessoires de pose), repérées une fois.
  const dynamic = useMemo(() => {
    const slots: DynamicSlot[][] = characters.map(() => []);
    groups.forEach((group, groupIndex) =>
      group.items.forEach(({ character, part }, instance) => {
        if (part.joint !== "fixed" || part.prop) {
          slots[character]!.push({ group: groupIndex, instance, part });
        }
      }),
    );
    return slots;
  }, [characters, groups]);

  const meshes = useRef<(InstancedMesh | null)[]>([]);
  const runtimes = useRef<Runtime[]>([]);
  const activitiesRef = useRef(activities);
  const flagsRef = useRef(flags);
  const kindOf = useCallback(
    (agentId: string) =>
      poseKindFor(activitiesRef.current[agentId]?.activity, flagsRef.current[agentId]?.paused),
    [],
  );
  const reducedMotion = useRef(false);
  const allResting = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Groupes dont des matrices ont changé pendant l'image courante (réutilisé : rien d'alloué par image).
  const dirty = useRef<boolean[]>([]);

  // Une image à la cadence des poses animées, quel que soit le nombre d'agents qui la demandent.
  const requestFrame = useCallback(() => {
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      invalidate();
    }, AVATAR_FRAME_MS);
  }, [invalidate]);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const wake = useCallback(() => {
    for (const runtime of runtimes.current) runtime.resting = false;
    allResting.current = false;
    invalidate();
  }, [invalidate]);

  // « Moins de mouvement » : valeur courante, puis suivi des changements en direct (poses figées ou non).
  useEffect(() => {
    reducedMotion.current = prefersReducedMotion();
    return watchReducedMotion((reduced) => {
      reducedMotion.current = reduced;
      wake();
    });
  }, [wake]);

  // Placement initial : couleurs, matrices au repos de toutes les pièces, machines de pose.
  useLayoutEffect(() => {
    const restPose = computeAgentPose(createAgentPose(), "rest", 0);
    meshes.current.length = groups.length;
    groups.forEach((group, groupIndex) => {
      const mesh = meshes.current[groupIndex];
      if (!mesh) return;
      group.items.forEach(({ character, part }, instance) => {
        writePartMatrix(
          mesh.instanceMatrix.array,
          instance * 16,
          characters[character]!,
          part,
          restPose,
        );
        mesh.setColorAt(instance, scratchColor.set(part.color));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    runtimes.current = characters.map((character) => ({
      machine: createPoseMachine(kindOf(character.agentId), 0),
      pose: createAgentPose(),
      resting: false,
    }));
    allResting.current = false;
    // Les pièces éclairées projettent : la carte d'ombres statique est refaite avec ces poses.
    getState().gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [groups, characters, getState, invalidate, kindOf]);

  // Une autre activité : l'avatar reprend sa fusion de pose, la scène redessine.
  useEffect(() => {
    activitiesRef.current = activities;
    flagsRef.current = flags;
    characters.forEach((character, index) => {
      const runtime = runtimes.current[index];
      if (!runtime) return;
      if (kindOf(character.agentId) !== runtime.machine.kind) {
        runtime.resting = false;
        allResting.current = false;
      }
    });
    invalidate();
  }, [activities, flags, characters, invalidate, kindOf]);

  useFrame((state) => {
    // Toutes les poses sont déjà posées : rien à écrire, aucune image à redemander.
    if (allResting.current) return;
    const now = state.clock.elapsedTime;
    let needsFrame = false;
    let settled = false;
    runtimes.current.forEach((runtime, index) => {
      if (runtime.resting) return;
      const character = characters[index]!;
      const kind = kindOf(character.agentId);
      const wasBlending = runtime.machine.blending;
      advancePose(runtime.machine, kind, now, runtime.pose, {
        reducedMotion: reducedMotion.current,
      });
      for (const slot of dynamic[index]!) {
        const mesh = meshes.current[slot.group];
        if (!mesh) continue;
        writePartMatrix(
          mesh.instanceMatrix.array,
          slot.instance * 16,
          character,
          slot.part,
          runtime.pose,
        );
        dirty.current[slot.group] = true;
      }
      const animated =
        !reducedMotion.current &&
        poseNeedsFrames(runtime.machine.kind, now - runtime.machine.since);
      if (animated) needsFrame = true;
      else runtime.resting = true;
      if (!runtime.machine.blending && (wasBlending || runtime.resting)) settled = true;
    });
    dirty.current.forEach((isDirty, group) => {
      if (!isDirty) return;
      dirty.current[group] = false;
      const mesh = meshes.current[group];
      if (mesh) mesh.instanceMatrix.needsUpdate = true;
    });
    if (settled) state.gl.shadowMap.needsUpdate = true;
    if (needsFrame) requestFrame();
    else allResting.current = true;
  });

  const selected = characters.find((character) => character.agentId === selectedAgentId);
  return (
    <>
      {groups.map((group, index) => (
        <instancedMesh
          // Le nombre d'instances fixe la taille des tampons : un autre nombre, un autre maillage.
          key={`${group.shape}:${group.emissive}:${group.items.length}`}
          ref={(mesh) => {
            meshes.current[index] = mesh;
          }}
          args={[
            resources.geometries[group.shape],
            group.emissive ? resources.emissive : resources.lit,
            group.items.length,
          ]}
          castShadow={!group.emissive}
          receiveShadow={!group.emissive}
          frustumCulled={false}
        />
      ))}
      {characters.map((character) => (
        <AgentHitZone
          key={character.agentId}
          volume={characterHitVolume(character)}
          onSelect={() => onSelectAgent(character.agentId)}
        />
      ))}
      {selected && <SelectionRing x={selected.pivot.x} z={selected.pivot.z} />}
    </>
  );
}
