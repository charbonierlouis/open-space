"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BoxGeometry,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  type Group,
} from "three";
import {
  poseKindFor,
  advancePose,
  createAgentPose,
  createPoseMachine,
  poseNeedsFrames,
  type AgentPose,
} from "../domain/agent-pose";
import type { AgentLiveState } from "../domain/agent-bubble";
import { characterHitVolume, placeCharacters, type PlacedCharacter } from "../domain/characters";
import type { FloorPlan } from "../domain/floor-plan";
import {
  AGENT_NECK,
  AGENT_SHOULDERS,
  agentAvatarParts,
  armSideOf,
  isHeadPart,
} from "./character-primitives";
import { mergeParts } from "./merged-parts";
import type { LocalPart } from "./primitives";
import { prefersReducedMotion } from "./reduced-motion";
import { AgentHitZone } from "./room";

/** Cadence des images d'une pose animée (frappe, main levée) : modérée, la scène reste en `demand`. */
export const AVATAR_FRAME_MS = 1000 / 15;

/** Accessoires partagés par tous les avatars (un seul jeu de géométries et de matériaux). */
function useSharedProps() {
  const shared = useMemo(
    () => ({
      body: new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
      folder: new MeshStandardMaterial({ color: "#f2b43a", roughness: 0.8 }),
      screen: new MeshBasicMaterial({ color: "#0b1220", toneMapped: false }),
      code: new MeshBasicMaterial({ color: "#4ade80", toneMapped: false }),
      thought: new MeshBasicMaterial({ color: "#ffffff", toneMapped: false }),
      box: new BoxGeometry(1, 1, 1),
      sphere: new SphereGeometry(0.5, 10, 8),
    }),
    [],
  );
  useEffect(
    () => () => {
      for (const resource of Object.values(shared)) resource.dispose();
    },
    [shared],
  );
  return shared;
}
type SharedProps = ReturnType<typeof useSharedProps>;

/** Un avatar d'agent : quatre maillages fusionnés (corps, tête, deux bras) et trois accessoires de pose. */
function AgentAvatar({
  character,
  activity,
  shared,
  requestFrame,
}: {
  character: PlacedCharacter;
  activity: AgentLiveState["activity"] | undefined;
  shared: SharedProps;
  requestFrame: () => void;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const { color, hairColor, skinColor, accessory } = character;
  const geometries = useMemo(() => {
    const parts = agentAvatarParts({ color, hairColor, skinColor, accessory });
    const side = (which: "left" | "right") => (part: LocalPart) => armSideOf(part.part) === which;
    const fixed = (part: LocalPart) => !isHeadPart(part.part) && armSideOf(part.part) === null;
    return {
      body: mergeParts(parts.filter(fixed), [0, 0, 0]),
      head: mergeParts(
        parts.filter((part) => isHeadPart(part.part)),
        AGENT_NECK,
      ),
      armLeft: mergeParts(parts.filter(side("left")), AGENT_SHOULDERS.left),
      armRight: mergeParts(parts.filter(side("right")), AGENT_SHOULDERS.right),
    };
  }, [color, hairColor, skinColor, accessory]);
  useEffect(
    () => () => {
      for (const geometry of Object.values(geometries)) geometry.dispose();
    },
    [geometries],
  );

  const head = useRef<Group>(null);
  const armLeft = useRef<Group>(null);
  const armRight = useRef<Group>(null);
  const folder = useRef<Group>(null);
  const terminal = useRef<Group>(null);
  const thoughts = useRef<Group>(null);
  const pose = useRef<AgentPose>(createAgentPose());
  const kind = poseKindFor(activity);
  const kindRef = useRef(kind);
  const machine = useRef(createPoseMachine(kind, 0));
  const resting = useRef(false);
  const reducedMotion = useRef(false);
  useEffect(() => {
    reducedMotion.current = prefersReducedMotion();
  }, []);
  // Une autre activité : l'avatar reprend sa fusion de pose, la scène redessine.
  useEffect(() => {
    kindRef.current = kind;
    resting.current = false;
    invalidate();
  }, [kind, invalidate]);

  useFrame((state) => {
    // Pose figée déjà posée : rien à redessiner, aucune image à redemander.
    if (resting.current) return;
    const now = state.clock.elapsedTime;
    const next = advancePose(machine.current, kindRef.current, now, pose.current, {
      reducedMotion: reducedMotion.current,
    });
    if (head.current) {
      head.current.rotation.x = -next.headPitch;
      head.current.rotation.y = next.headYaw;
    }
    if (armLeft.current) armLeft.current.rotation.x = next.armLeftPitch;
    if (armRight.current) armRight.current.rotation.x = next.armRightPitch;
    if (folder.current) folder.current.visible = next.folder;
    if (terminal.current) terminal.current.visible = next.terminal;
    if (thoughts.current) thoughts.current.visible = next.thoughts;
    if (
      !reducedMotion.current &&
      poseNeedsFrames(machine.current.kind, now - machine.current.since)
    ) {
      requestFrame();
    } else {
      resting.current = true;
    }
  });

  return (
    <group
      position={[character.pivot.x, character.pivot.y, character.pivot.z]}
      rotation={[0, character.rotationY, 0]}
    >
      <mesh geometry={geometries.body} material={shared.body} />
      <group ref={head} position={AGENT_NECK}>
        <mesh geometry={geometries.head} material={shared.body} />
      </group>
      <group ref={armLeft} position={AGENT_SHOULDERS.left}>
        <mesh geometry={geometries.armLeft} material={shared.body} />
      </group>
      <group ref={armRight} position={AGENT_SHOULDERS.right}>
        <mesh geometry={geometries.armRight} material={shared.body} />
      </group>
      {/* Le dossier consulté, tenu à deux mains devant lui. */}
      <group ref={folder} visible={false} position={[0, 0.6, -0.5]} rotation={[-0.5, 0, 0]}>
        <mesh geometry={shared.box} material={shared.folder} scale={[0.34, 0.03, 0.26]} />
      </group>
      {/* La fenêtre de terminal posée sur le bureau, à droite de l'écran. */}
      <group
        ref={terminal}
        visible={false}
        position={[0.68, 0.38, -0.95]}
        rotation={[-0.25, -0.2, 0]}
      >
        <mesh geometry={shared.box} material={shared.screen} scale={[0.32, 0.22, 0.02]} />
        {[0.06, 0, -0.06].map((y, index) => (
          <mesh
            key={y}
            geometry={shared.box}
            material={shared.code}
            position={[-0.04 + index * 0.02, y, -0.012]}
            scale={[0.18 - index * 0.04, 0.02, 0.005]}
          />
        ))}
      </group>
      {/* Les bulles de pensée au-dessus de la tête. */}
      <group ref={thoughts} visible={false}>
        {(
          [
            [0.17, 1.0, -0.02, 0.05],
            [0.25, 1.1, -0.02, 0.07],
            [0.35, 1.22, -0.02, 0.1],
          ] as const
        ).map(([x, y, z, size]) => (
          <mesh
            key={y}
            geometry={shared.sphere}
            material={shared.thought}
            position={[x, y, z]}
            scale={size}
          />
        ))}
      </group>
    </group>
  );
}

/** Anneau au sol sous l'agent sélectionné (son panneau est ouvert). */
function SelectionRing({ x, z }: { x: number; z: number }) {
  return (
    <mesh position={[x, 0.04, z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={5}>
      <ringGeometry args={[0.58, 0.72, 40]} />
      <meshBasicMaterial color="#4F46E5" toneMapped={false} />
    </mesh>
  );
}

/**
 * Les agents de l'étage (#8), un avatar par poste occupé (hors CEO, animé par `CeoStageLayer`). Chaque
 * avatar prend la pose de son activité en direct et change en temps réel avec elle ; les poses figées
 * (repos, lecture, réflexion, fin, erreur) ne coûtent aucune image, les poses animées en demandent à
 * `AVATAR_FRAME_MS` seulement. « Moins de mouvement » : toutes les poses sont figées. Pas d'ombre
 * portée : la carte d'ombres est statique. Un clic sur l'agent le sélectionne.
 */
export function AgentAvatarLayer({
  plan,
  activities,
  selectedAgentId,
  onSelectAgent,
}: {
  plan: FloorPlan;
  activities: Readonly<Record<string, AgentLiveState | undefined>>;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const shared = useSharedProps();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const characters = useMemo(
    () => plan.rooms.flatMap((room) => placeCharacters(room.workstations)).filter((c) => !c.ceo),
    [plan],
  );
  const selected = characters.find((character) => character.agentId === selectedAgentId);
  return (
    <>
      {characters.map((character) => (
        <AgentAvatar
          key={character.agentId}
          character={character}
          activity={activities[character.agentId]?.activity}
          shared={shared}
          requestFrame={requestFrame}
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

export { SelectionRing };
