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
  shownPoseKind,
  type AgentPose,
  type PoseMachine,
} from "../domain/agent-pose";
import type { AgentFlags, AgentLiveState } from "../domain/agent-bubble";
import { ambientPoseOf, isAmbianceMoving } from "../domain/ambiance-state";
import { bodyAt } from "../domain/break-trip";
import { characterHitVolume, placeCharacters } from "../domain/characters";
import type { FloorPlan } from "../domain/floor-plan";
import { turnTowards } from "../domain/walk-route";
import { AgentAnchor } from "./agent-anchor";
import type { AgentAnchors } from "./agent-anchors";
import type { AmbianceLife } from "./ambiance-life";
import { layoutAvatars, writePartMatrix } from "./avatar-matrices";
import type { AvatarPart } from "./character-primitives";
import { useSharedResources } from "./primitive-instances";
import { prefersReducedMotion, watchReducedMotion } from "./reduced-motion";
import { AgentHitZone } from "./room";

/** Cadence des images d'une pose animée (frappe, main levée) : modérée, la scène reste en `demand`. */
export const AVATAR_FRAME_MS = 1000 / 15;

/** Vitesse à laquelle un agent pivote (radians par seconde), et plus long pas de temps pris en compte. */
const TURN_SPEED = 9;
const MAX_TURN_SECONDS = 0.1;

/** Une pièce d'un avatar : sa place (groupe, instance) dans les maillages instanciés. */
interface PartSlot {
  group: number;
  instance: number;
  part: AvatarPart;
}

/**
 * État d'animation d'un avatar : sa machine de pose, la pose affichée, où il est (son poste, ou en
 * pause ailleurs), et s'il est déjà posé (figé).
 */
interface Runtime {
  machine: PoseMachine;
  pose: AgentPose;
  resting: boolean;
  pivot: { x: number; y: number; z: number };
  rotationY: number;
  /** Loin de sa chaise (ou pas encore dans l'axe) à la dernière image : tout l'avatar est réécrit. */
  displaced: boolean;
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
 * pose (fin de fusion, pose figée), pas à chaque image d'une pose animée. Tant qu'un agent marche, le
 * recalcul attend (#345, option A) : son ombre reste à son point de départ jusqu'à son arrivée.
 *
 * Déplacements (#244) : `life` dit où est chaque agent en pause ; seuls ceux-là sont réécrits en entier.
 * Leur bulle, leur zone de clic et l'anneau suivent par `anchors`.
 */
export function AgentAvatarLayer({
  plan,
  activities,
  flags,
  selectedAgentId,
  onSelectAgent,
  life,
  anchors,
}: {
  plan: FloorPlan;
  activities: Readonly<Record<string, AgentLiveState | undefined>>;
  /** États tirés des tâches (ceux des pastilles) : seul « En pause » change l'attitude. */
  flags: Readonly<Record<string, AgentFlags | undefined>>;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
  life: AmbianceLife;
  anchors: AgentAnchors;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const getState = useThree((state) => state.get);
  const resources = useSharedResources();
  const characters = useMemo(
    () => plan.rooms.flatMap((room) => placeCharacters(room.workstations)).filter((c) => !c.ceo),
    [plan],
  );
  const groups = useMemo(() => layoutAvatars(characters), [characters]);
  // Toutes les pièces de chaque agent, et celles qu'une pose anime (tête, bras, jambes, accessoires),
  // repérées une fois.
  const { every, dynamic } = useMemo(() => {
    const every: PartSlot[][] = characters.map(() => []);
    groups.forEach((group, groupIndex) =>
      group.items.forEach(({ character, part }, instance) => {
        every[character]!.push({ group: groupIndex, instance, part });
      }),
    );
    const dynamic = every.map((slots) =>
      slots.filter(({ part }) => part.joint !== "fixed" || part.prop || part.stance),
    );
    return { every, dynamic };
  }, [characters, groups]);

  const meshes = useRef<(InstancedMesh | null)[]>([]);
  const runtimes = useRef<Runtime[]>([]);
  const activitiesRef = useRef(activities);
  const flagsRef = useRef(flags);
  const kindOf = useCallback(
    (agentId: string) =>
      poseKindFor(
        activitiesRef.current[agentId]?.activity,
        flagsRef.current[agentId]?.paused ?? flagsRef.current[agentId]?.pausedByUser,
      ),
    [],
  );
  const reducedMotion = useRef(false);
  const allResting = useRef(false);
  // La carte d'ombres est périmée : refaite dès que plus personne ne marche.
  const shadowsDue = useRef(false);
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

  // Un départ, une arrivée, un étirement, un rappel : la scène reprend.
  useEffect(() => life.subscribe(wake), [life, wake]);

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
      pivot: { ...character.pivot },
      rotationY: character.rotationY,
      displaced: true,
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

  useFrame((state, delta) => {
    // Toutes les poses sont déjà posées : rien à écrire, aucune image à redemander.
    if (allResting.current) return;
    const now = state.clock.elapsedTime;
    const lifeNow = life.now();
    const turn = TURN_SPEED * Math.min(delta, MAX_TURN_SECONDS);
    let needsFrame = false;
    let settled = false;
    runtimes.current.forEach((runtime, index) => {
      if (runtime.resting) return;
      const character = characters[index]!;
      const { agentId, pivot: home } = character;
      const trip = life.state.trips.get(agentId);
      const body = trip ? bodyAt(trip, lifeNow) : null;
      const away = body !== null && body.away;
      const kind = shownPoseKind(kindOf(agentId), ambientPoseOf(life.state, agentId, lifeNow));
      const wasBlending = runtime.machine.blending;
      advancePose(runtime.machine, kind, now, runtime.pose, {
        reducedMotion: reducedMotion.current,
      });
      runtime.pose.standing = away && body.standing;
      const { pivot } = runtime;
      pivot.x = away ? body.x : home.x;
      pivot.y = away ? body.y : home.y;
      pivot.z = away ? body.z : home.z;
      const heading = away ? body.yaw : character.rotationY;
      runtime.rotationY = reducedMotion.current
        ? heading
        : turnTowards(runtime.rotationY, heading, turn);
      const turning = runtime.rotationY !== heading;
      const displaced = away || turning;
      // La dernière image, une fois rassis, remet aussi les pièces fixes à leur place.
      const moved = displaced || runtime.displaced;
      runtime.displaced = displaced;
      if (moved) anchors.move(agentId, pivot.x - home.x, pivot.y - home.y, pivot.z - home.z);
      for (const slot of moved ? every[index]! : dynamic[index]!) {
        const mesh = meshes.current[slot.group];
        if (!mesh) continue;
        writePartMatrix(
          mesh.instanceMatrix.array,
          slot.instance * 16,
          runtime,
          slot.part,
          runtime.pose,
        );
        dirty.current[slot.group] = true;
      }
      const animated =
        !reducedMotion.current &&
        (runtime.machine.blending ||
          turning ||
          (body !== null && body.moving) ||
          poseNeedsFrames(runtime.machine.kind, now - runtime.machine.since));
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
    if (settled) shadowsDue.current = true;
    if (shadowsDue.current && !isAmbianceMoving(life.state, lifeNow)) {
      shadowsDue.current = false;
      state.gl.shadowMap.needsUpdate = true;
    }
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
        <AgentAnchor key={character.agentId} anchors={anchors} agentId={character.agentId}>
          <AgentHitZone
            volume={characterHitVolume(character)}
            onSelect={() => onSelectAgent(character.agentId)}
          />
        </AgentAnchor>
      ))}
      {selected && (
        <AgentAnchor key={selected.agentId} anchors={anchors} agentId={selected.agentId} grounded>
          <SelectionRing x={selected.pivot.x} z={selected.pivot.z} />
        </AgentAnchor>
      )}
    </>
  );
}
