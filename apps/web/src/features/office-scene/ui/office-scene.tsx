"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Vector3, type DirectionalLight } from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, type OrbitControlsChangeEvent } from "@react-three/drei";
import { ISOMETRIC_AZIMUTH, orbitPosition } from "../domain/camera-bounds";
import type { CameraCommandChannel } from "../domain/camera-commands";
import { stepZoom, zoomBase } from "../domain/camera-zoom";
import { computeCameraClipping, MIN_CAMERA_DISTANCE } from "../domain/camera-clipping";
import { flushInertia } from "./controls-inertia";
import { createPanKeeper } from "../domain/pan-keeper";
import {
  createTransitionStep,
  stepTransition,
  zoomRangeDuringTransition,
  type CameraPose,
  type ZoomRange,
} from "../domain/camera-transition";
import { computeShadowFrustum } from "../domain/shadow-frustum";
import {
  DAY_LIGHTING,
  isNoticeableChange,
  lightingAt,
  type DayLighting,
} from "../domain/day-lighting";
import type { CellSlot } from "../domain/building-grid";
import { layoutChats } from "../domain/chat-layout";
import { computeFloorPlan, type FloorPlan, type OfficeRoomInput } from "../domain/floor-plan";
import { computeFraming, framingAreaKey } from "../domain/floor-framing";
import { zoomBucket, zoomOfBucket } from "../domain/room-label";
import { IDLE_CEO_STAGE, type CeoStage } from "../domain/ceo-stage";
import { AgentAnchor } from "./agent-anchor";
import { createAgentAnchors } from "./agent-anchors";
import { AgentAvatarLayer } from "./agent-avatar";
import {
  agentBubbles,
  bubbleMode,
  groupBubblesByRoom,
  resolveOverlaps,
  type AgentBubble,
  type AgentFlags,
  type SinglePastille,
  type AgentLiveState,
} from "../domain/agent-bubble";
import { CeoStageLayer } from "./ceo-avatar";
import { PrimitiveInstances } from "./primitive-instances";
import { prefersReducedMotion } from "./reduced-motion";
import {
  AgentBubbleView,
  ChatBubbleView,
  FreeCellView,
  PlacedRoomView,
  RoomBadgeView,
} from "./room";
import { buildCeoScreenDigits } from "./ceo-office-primitives";
import { buildScenePrimitives } from "./scene-primitives";
import { useAmbianceLife } from "./use-ambiance-life";

const NO_ROOMS: readonly OfficeRoomInput[] = [];
const NO_SLOTS: readonly CellSlot[] = [];

/** Ce que la scène sait du CEO (#89) : ce qu'il fait, et les tâches qu'il a réparties aujourd'hui. */
export interface CeoSceneState {
  stage: CeoStage;
  distributedToday: number;
}
const NO_CEO: CeoSceneState = { stage: IDLE_CEO_STAGE, distributedToday: 0 };
const NO_FLAGS: Readonly<Record<string, AgentFlags>> = {};
const NO_ACTIVITIES: Readonly<Record<string, AgentLiveState>> = {};

export interface OfficeSceneProps {
  /** Bureaux à afficher, une pièce chacun ; vide : le bureau par défaut. Mémoïsé par l'appelant. */
  rooms?: readonly OfficeRoomInput[];
  /** Bureau cadré par la caméra ; `null` : vue d'ensemble de l'étage. */
  focusedOfficeId?: string | null;
  /** Clic sur une pièce de la scène. */
  onSelectOffice?: (officeId: string) => void;
  /** Clic sur un agent (son avatar ou sa bulle) : le sélectionne, ouvre son panneau. */
  onSelectAgent?: (agentId: string) => void;
  /** Ce que fait chaque agent en ce moment (#8), par identifiant ; un agent absent est au repos. Mémoïsé par l'appelant. */
  activities?: Readonly<Record<string, AgentLiveState>>;
  /** L'ordinateur qui exécute les agents n'est plus relié. */
  offline?: boolean;
  /** Ce que les tâches disent de chaque agent (en cours, à relire, en pause). Mémoïsé par l'appelant. */
  agentFlags?: Readonly<Record<string, AgentFlags>>;
  /** Agent dont le panneau est ouvert : un anneau au sol sous lui. */
  selectedAgentId?: string | null;
  /** Emplacements libres autour du bâtiment, affichés en pointillés ; mémoïsé par l'appelant. */
  freeSlots?: readonly CellSlot[];
  /** Emplacement de la salle de pause (#250) ; `null` : aucune. Mémoïsé par l'appelant. */
  breakRoomSlot?: CellSlot | null;
  /** Les agents libres prennent des pauses (#245) ; désactivé : tous assis, aucune image en plus. */
  ambianceAnimations?: boolean;
  /** Clic sur « Nouvelle pièce ici » d'un emplacement libre. */
  onCreateAt?: (slot: CellSlot) => void;
  /** Canal des commandes de caméra (zoom +/−, tout l'étage), émises par les boutons de la page. */
  cameraCommands?: CameraCommandChannel;
  /** Le CEO du bureau d'honneur : animation (réfléchit, confie) et compteur de l'écran mural. */
  ceo?: CeoSceneState;
  /**
   * Heure courante (ms depuis l'epoch) : la lumière de l'étage suit l'heure locale (#15, cosmétique).
   * Absente : plein jour. Rafraîchie par l'appelant (au plus une fois par demi-minute).
   */
  now?: number;
}

/** Ombres statiques : la carte d'ombres n'est recalculée qu'au changement de disposition. */
function StaticShadows({ plan }: { plan: FloorPlan }) {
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
  }, [getState, plan]);
  return null;
}

/**
 * Caméra : cadre l'étage (ou le bureau ciblé) et limite pan / zoom à ce cadrage. Le cadrage
 * initial est direct ; les changements de cible ou de disposition sont animés (lissage
 * exponentiel dans `useFrame`, sans allocation), ou directs si l'utilisateur préfère moins de
 * mouvement. Un redimensionnement ne recadre pas (le zoom reste à l'utilisateur), mais en revanche
 * chaque changement de disposition (bureau créé ou redimensionné, autre cible : clé de contenu
 * `framingAreaKey`) recadre et écrase le zoom et le pan de l'utilisateur ; un plan reconstruit à
 * l'identique, ou qui ne change que d'occupants, ne recadre pas. La distance de la caméra et ses plans
 * proche / lointain suivent l'emprise de l'étage (`computeCameraClipping`). La transition est bornée (plage de zoom, immobilité, durée maximale).
 */
function CameraRig({
  plan,
  focusedOfficeId,
  cameraCommands,
}: {
  plan: FloorPlan;
  focusedOfficeId: string | null;
  cameraCommands?: CameraCommandChannel;
}) {
  const size = useThree((state) => state.size);
  const getState = useThree((state) => state.get);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const framing = useMemo(
    () => computeFraming(plan, focusedOfficeId, size),
    [plan, focusedOfficeId, size],
  );
  const framingRef = useRef(framing);
  // Synchronisé avant l'effet de cadrage ci-dessous (effets exécutés dans l'ordre).
  useLayoutEffect(() => {
    framingRef.current = framing;
  }, [framing]);
  const areaKey = framingAreaKey(plan, focusedOfficeId);
  const clipping = useMemo(() => computeCameraClipping(plan.footprint), [plan]);
  const { distance, near, far } = clipping;
  const ready = size.width > 0 && size.height > 0;
  // Incrémenté par la commande « tout l'étage » : le recadrage a lieu après le rendu qui l'accompagne
  // (ex. retour à la vue d'ensemble), donc avec le cadrage à jour.
  const [fitRequest, setFitRequest] = useState(0);
  const placed = useRef(false);
  const animating = useRef(false);
  const placing = useRef(false);
  const elapsed = useRef(0);
  // Objets réutilisés à chaque image de la transition (pas d'allocation dans `useFrame`).
  const scratch = useRef({
    current: { x: 0, z: 0, zoom: 1 } satisfies CameraPose,
    goal: { x: 0, z: 0, zoom: 1 } satisfies CameraPose,
    range: { min: 0, max: 0 } satisfies ZoomRange,
    step: createTransitionStep(),
  });

  // Limites et suspension lues dans des refs à chaque évènement : le gestionnaire reste valable
  // quand le cadrage change (voir `createPanKeeper`). Créé avant les effets de cadrage.
  const keepPanRef = useRef<ReturnType<typeof createPanKeeper>>(null);
  useLayoutEffect(() => {
    keepPanRef.current = createPanKeeper({
      pan: () => framingRef.current.bounds.pan,
      suspended: () => animating.current || placing.current,
    });
  }, []);

  // Distance et plans de clipping suivant l'étage : la caméra est éloignée (ou rapprochée) de sa
  // cible en gardant sa direction, avant le cadrage ci-dessous.
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    const { camera, invalidate } = getState();
    if (controls) {
      const { x, y, z } = camera.position;
      const current = Math.hypot(
        x - controls.target.x,
        y - controls.target.y,
        z - controls.target.z,
      );
      if (current > 0) {
        const scale = distance / current;
        camera.position.x = controls.target.x + (x - controls.target.x) * scale;
        camera.position.y = controls.target.y + (y - controls.target.y) * scale;
        camera.position.z = controls.target.z + (z - controls.target.z) * scale;
      }
    }
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
    invalidate();
  }, [distance, near, far, getState]);

  useLayoutEffect(() => {
    if (!ready) return;
    const controls = controlsRef.current;
    if (!controls) return;
    const { target, zoom } = framingRef.current;
    const { camera, invalidate } = getState();
    // Le reste d'inertie d'un pan en cours est vidé avant de poser la cible : sinon il la pousserait
    // encore après le recadrage. `update()` émet `change` : pas de correction de pan pendant ce temps.
    placing.current = true;
    try {
      flushInertia(controls);
    } finally {
      placing.current = false;
    }
    if (placed.current && !prefersReducedMotion()) {
      animating.current = true;
      elapsed.current = 0;
    } else {
      placed.current = true;
      animating.current = false;
      // `controls.update()` émet `change` alors que drei détient peut-être encore l'ancien
      // `onChange` : pas de correction de pan pendant la mise en place directe.
      placing.current = true;
      camera.position.x += target.x - controls.target.x;
      camera.position.z += target.z - controls.target.z;
      controls.target.x = target.x;
      controls.target.z = target.z;
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      try {
        controls.update();
      } finally {
        placing.current = false;
      }
    }
    invalidate();
    // `areaKey` (contenu) remplace `plan` : le cadrage lui-même est lu dans `framingRef`.
    // `fitRequest` : recadrage demandé par le bouton « Voir tout l'étage ».
  }, [areaKey, ready, fitRequest, getState]);

  // Commandes de la page : zoom borné par la plage du cadrage courant, recadrage.
  useEffect(() => {
    if (!cameraCommands) return;
    return cameraCommands.subscribe((command) => {
      if (command === "fit") {
        setFitRequest((n) => n + 1);
        return;
      }
      const controls = controlsRef.current;
      if (!controls) return;
      const { camera, invalidate } = getState();
      const framed = framingRef.current;
      // Transition de cadrage en cours : on la termine sur place (pose d'arrivée), sinon `useFrame`
      // écraserait le zoom à l'image suivante.
      const base = zoomBase({
        animating: animating.current,
        current: camera.zoom,
        goal: framed.zoom,
      });
      if (animating.current) {
        camera.position.x += framed.target.x - controls.target.x;
        camera.position.z += framed.target.z - controls.target.z;
        controls.target.x = framed.target.x;
        controls.target.z = framed.target.z;
        controls.minZoom = framed.minZoom;
        controls.maxZoom = framed.bounds.zoom.max;
      }
      camera.zoom = stepZoom(base, command === "zoom-in" ? "in" : "out", {
        min: controls.minZoom,
        max: controls.maxZoom,
      });
      animating.current = false;
      camera.updateProjectionMatrix();
      controls.update();
      invalidate();
    });
  }, [cameraCommands, getState]);

  // Plage de zoom des contrôles (après l'effet de cadrage, qui fixe `animating`). Pendant une
  // transition on garde la plus large des deux plages : le `minZoom` du nouveau cadrage ne
  // s'applique qu'à l'arrivée, sinon le zoom sauterait.
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const next = { min: framing.minZoom, max: framing.bounds.zoom.max };
    const range = animating.current
      ? zoomRangeDuringTransition({ min: controls.minZoom, max: controls.maxZoom }, next)
      : next;
    controls.minZoom = range.min;
    controls.maxZoom = range.max;
  }, [framing]);

  useFrame((state, delta) => {
    const controls = controlsRef.current;
    if (!animating.current || !controls) return;
    const { camera } = state;
    // Le but suit le cadrage courant (la fenêtre a pu changer pendant la transition).
    const { target, zoom, minZoom, bounds } = framingRef.current;
    const { current, goal, range, step } = scratch.current;
    current.x = controls.target.x;
    current.z = controls.target.z;
    current.zoom = camera.zoom;
    goal.x = target.x;
    goal.z = target.z;
    goal.zoom = zoom;
    range.min = minZoom;
    range.max = bounds.zoom.max;
    stepTransition(current, goal, range, delta, elapsed.current, step);
    elapsed.current = step.elapsed;
    const { pose } = step;
    camera.position.x += pose.x - controls.target.x;
    camera.position.z += pose.z - controls.target.z;
    controls.target.x = pose.x;
    controls.target.z = pose.z;
    camera.zoom = pose.zoom;
    camera.updateProjectionMatrix();
    controls.update();
    if (step.done) {
      animating.current = false;
      controls.minZoom = minZoom;
      controls.maxZoom = bounds.zoom.max;
    } else {
      // `frameloop="demand"` : tant que la transition dure, on réclame l'image suivante.
      state.invalidate();
    }
  });

  const { azimuth, polar } = framing.bounds;
  const keepInsideFraming = (event?: OrbitControlsChangeEvent) => {
    if (event?.target) keepPanRef.current?.(event.target);
  };

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enablePan
      screenSpacePanning={false}
      enableRotate
      minAzimuthAngle={azimuth.min}
      maxAzimuthAngle={azimuth.max}
      minPolarAngle={polar.min}
      maxPolarAngle={polar.max}
      onChange={keepInsideFraming}
    />
  );
}

/**
 * Soleil et carte d'ombres. Le frustum d'ombre suit l'emprise de l'étage (une lumière trop proche
 * ou un frustum trop petit couperait les ombres des pièces éloignées) ; la matrice de projection
 * doit être recalculée à la main quand il change. La taille de la carte reste fixe (2048).
 */
function Sun({ plan, lighting }: { plan: FloorPlan; lighting: DayLighting }) {
  const lightRef = useRef<DirectionalLight>(null);
  const frustum = useMemo(() => computeShadowFrustum(plan.footprint), [plan]);
  useLayoutEffect(() => {
    lightRef.current?.shadow.camera.updateProjectionMatrix();
  }, [frustum]);
  const { halfSize, near, far, position } = frustum;
  return (
    <directionalLight
      ref={lightRef}
      position={position}
      color={lighting.sunColor}
      intensity={lighting.sunIntensity}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-camera-left={-halfSize}
      shadow-camera-right={halfSize}
      shadow-camera-top={halfSize}
      shadow-camera-bottom={-halfSize}
      shadow-camera-near={near}
      shadow-camera-far={far}
      shadow-bias={-0.0005}
      shadow-normalBias={0.03}
    />
  );
}

/**
 * Lumière retenue pour l'affichage : ne suit `lighting` que lorsque l'écart devient visible
 * (`isNoticeableChange`). Entre deux changements, la scène ne se redessine pas ; à chaque
 * changement, un seul rendu. Pas de fondu : un pas d'une demi-minute est déjà imperceptible, ce qui
 * satisfait aussi `prefers-reduced-motion`. La direction du soleil étant fixe, la carte d'ombres
 * statique n'est jamais recalculée pour la lumière.
 */
function useAppliedLighting(lighting: DayLighting): DayLighting {
  const [applied, setApplied] = useState(lighting);
  if (isNoticeableChange(applied, lighting)) setApplied(lighting);
  return applied;
}

const AZIMUTH_STEP = Math.PI / 36;
const VIEW_DIRECTION = new Vector3();

/** Cap de la caméra, mis à jour en état React seulement par pas de `AZIMUTH_STEP`. */
function useAzimuthThreshold(enabled: boolean): number {
  const invalidate = useThree((state) => state.invalidate);
  const [step, setStep] = useState(() => Math.round(ISOMETRIC_AZIMUTH / AZIMUTH_STEP));
  // À la reprise du suivi, une image est demandée pour rattraper le cap.
  useEffect(() => {
    if (enabled) invalidate();
  }, [enabled, invalidate]);
  useFrame(({ camera }) => {
    if (!enabled) return;
    const direction = camera.getWorldDirection(VIEW_DIRECTION);
    const next = Math.round(Math.atan2(-direction.x, -direction.z) / AZIMUTH_STEP);
    if (next !== step) setStep(next);
  });
  return step * AZIMUTH_STEP;
}

/**
 * Zoom de la caméra, mis à jour en état React seulement quand il franchit un seuil (`zoomBucket`) :
 * les étiquettes et boutons se recomposent à ces seuils, pas à chaque image (rien alloué par image).
 */
function useZoomThreshold(): number {
  const getState = useThree((state) => state.get);
  const [bucket, setBucket] = useState(() => zoomBucket(getState().camera.zoom));
  const current = useRef(bucket);
  useFrame(({ camera, invalidate }) => {
    const next = zoomBucket(camera.zoom);
    if (next === current.current) return;
    current.current = next;
    setBucket(next);
    invalidate();
  });
  return zoomOfBucket(bucket);
}

function Floor({
  rooms,
  freeSlots,
  focusedOfficeId,
  onSelectOffice,
  onSelectAgent,
  breakRoomSlot,
  ambianceAnimations,
  onCreateAt,
  cameraCommands,
  ceo,
  activities,
  offline,
  agentFlags,
  selectedAgentId,
  now,
}: Required<Omit<OfficeSceneProps, "cameraCommands" | "now">> & {
  cameraCommands?: CameraCommandChannel;
  now?: number;
}) {
  const target = useMemo(() => (now === undefined ? DAY_LIGHTING : lightingAt(now)), [now]);
  const lighting = useAppliedLighting(target);
  const plan = useMemo(
    () => computeFloorPlan(rooms, freeSlots, breakRoomSlot && { slot: breakRoomSlot }),
    [rooms, freeSlots, breakRoomSlot],
  );
  const [anchors] = useState(createAgentAnchors);
  const { life, chats } = useAmbianceLife({
    plan,
    activities,
    offline,
    flags: agentFlags,
    enabled: ambianceAnimations,
  });
  const zoom = useZoomThreshold();
  // Recalculé au changement de données ou de pièce ciblée seulement (sol plus clair), jamais par image.
  const primitives = useMemo(
    () => buildScenePrimitives(plan, focusedOfficeId),
    [plan, focusedOfficeId],
  );
  // Les chiffres de l'écran mural dans leur propre lot : un nouveau compteur ne reconstruit pas le reste.
  const digits = useMemo(
    () => buildCeoScreenDigits(plan, ceo.distributedToday),
    [plan, ceo.distributedToday],
  );
  const ceoRoom = plan.rooms.find((room) => room.kind === "ceo");
  const ceoAgentId = ceoRoom?.workstations.find((station) => station.occupant?.ceo)?.occupant?.id;
  // Recalculées au changement d'activité ou de disposition seulement (l'état React ne bouge pas par image).
  const ceoMode = ceo.stage.mode;
  const bubbles = useMemo(
    () => agentBubbles(plan, activities, { offline, flags: agentFlags, ceoStage: ceoMode }),
    [plan, activities, offline, agentFlags, ceoMode],
  );
  // Texte, picto, ou regroupés par pièce quand tout est trop petit : décidé aux seuils de zoom seulement.
  const { modes, grouped } = useMemo(() => {
    const singles: SinglePastille[] = [];
    const grouped: AgentBubble[] = [];
    for (const bubble of bubbles) {
      const mode = bubbleMode(bubble, {
        focused: bubble.officeId !== null && bubble.officeId === focusedOfficeId,
        zoom,
      });
      if (mode === "grouped") grouped.push(bubble);
      else if (mode !== "hidden") singles.push({ bubble, mode });
    }
    return { modes: singles, grouped };
  }, [bubbles, focusedOfficeId, zoom]);
  // La rotation de la caméra change les recouvrements : suivie par seuils, comme le zoom, et
  // seulement quand une pastille « Complet » peut être réduite ou pendant une discussion.
  const azimuth = useAzimuthThreshold(
    chats.length > 0 || modes.some((item) => item.mode === "full"),
  );
  const { singles, chatBubbles } = useMemo(() => {
    const view = { zoom, azimuth };
    const layout = layoutChats(modes, chats, view);
    return { singles: resolveOverlaps(layout.pastilles, view), chatBubbles: layout.bubbles };
  }, [modes, chats, zoom, azimuth]);
  const chatting = useMemo(
    () => new Set(chats.flatMap((chat) => chat.agents.map((agent) => agent.agentId))),
    [chats],
  );
  const badges = useMemo(() => groupBubblesByRoom(grouped), [grouped]);

  return (
    <>
      <color attach="background" args={[lighting.background]} />
      <hemisphereLight
        color={lighting.skyColor}
        groundColor={lighting.groundColor}
        intensity={lighting.ambientIntensity}
      />
      <Sun plan={plan} lighting={lighting} />
      {plan.rooms.map((placed) => {
        const officeId = placed.officeId;
        return (
          <PlacedRoomView
            key={officeId ?? placed.kind}
            room={placed}
            focused={officeId !== null && officeId === focusedOfficeId}
            zoom={zoom}
            onSelect={officeId === null ? undefined : () => onSelectOffice(officeId)}
          />
        );
      })}
      {singles.map(({ bubble, mode }) => {
        const view = (
          <AgentBubbleView
            key={bubble.agentId}
            bubble={bubble}
            mode={mode}
            onSelect={() => onSelectAgent(bubble.agentId)}
          />
        );
        // En discussion, la pastille est déjà placée là où l'agent se tient (`layoutChats`).
        if (chatting.has(bubble.agentId)) return view;
        return (
          <AgentAnchor key={bubble.agentId} anchors={anchors} agentId={bubble.agentId}>
            {view}
          </AgentAnchor>
        );
      })}
      {chatBubbles.map((bubble) => (
        <ChatBubbleView key={bubble.key} bubble={bubble} />
      ))}
      {badges.map((badge) => (
        <RoomBadgeView
          key={badge.officeId ?? "default"}
          badge={badge}
          onSelect={() => {
            if (badge.officeId !== null) onSelectOffice(badge.officeId);
          }}
        />
      ))}
      {plan.freeCells.map((cell) => (
        <FreeCellView
          key={`${cell.slot.x},${cell.slot.y}`}
          cell={cell}
          room={cell.room}
          zoom={zoom}
          onCreate={() => onCreateAt(cell.slot)}
        />
      ))}
      <PrimitiveInstances primitives={primitives} />
      <PrimitiveInstances primitives={digits} />
      <AgentAvatarLayer
        plan={plan}
        activities={activities}
        flags={agentFlags}
        selectedAgentId={selectedAgentId}
        onSelectAgent={onSelectAgent}
        life={life}
        anchors={anchors}
      />
      <CeoStageLayer
        plan={plan}
        stage={ceo.stage}
        distributedToday={ceo.distributedToday}
        focused={ceoRoom !== undefined && ceoRoom.officeId === focusedOfficeId}
        selected={ceoAgentId !== undefined && ceoAgentId === selectedAgentId}
        onSelect={() => {
          if (ceoAgentId !== undefined) onSelectAgent(ceoAgentId);
        }}
      />
      <StaticShadows plan={plan} />
      <CameraRig plan={plan} focusedOfficeId={focusedOfficeId} cameraCommands={cameraCommands} />
    </>
  );
}

const noop = () => {};
const INITIAL_CAMERA_POSITION = orbitPosition(
  Math.PI / 4,
  Math.acos(1 / Math.sqrt(3)),
  MIN_CAMERA_DISTANCE,
);

/**
 * Scène 3D de l'étage : une pièce par bureau, caméra orthographique isométrique, lumières douces,
 * ombres.
 *
 * `frameloop="demand"` : on ne rend une image que sur interaction, changement de données ou de
 * cadrage, pendant la transition de caméra, et à `AVATAR_FRAME_MS` tant qu'un avatar a une pose
 * animée (frappe, main levée) : au repos, la scène ne coûte rien. Les poses figées (lecture,
 * réflexion…) et « moins de mouvement » ne demandent aucune image. Un agent libre qui marche ou s'étire
 * (#244) en demande à la même cadence, le temps du geste seulement.
 */
export function OfficeScene({
  rooms = NO_ROOMS,
  freeSlots = NO_SLOTS,
  breakRoomSlot = null,
  ambianceAnimations = false,
  focusedOfficeId = null,
  onSelectOffice = noop,
  onSelectAgent = noop,
  onCreateAt = noop,
  cameraCommands,
  ceo = NO_CEO,
  activities = NO_ACTIVITIES,
  offline = false,
  agentFlags = NO_FLAGS,
  selectedAgentId = null,
  now,
}: OfficeSceneProps) {
  return (
    <Canvas
      orthographic
      frameloop="demand"
      shadows="percentage"
      dpr={[1, 2]}
      camera={{ position: INITIAL_CAMERA_POSITION, zoom: 50, near: 0.1, far: 200 }}
    >
      <Floor
        rooms={rooms}
        freeSlots={freeSlots}
        breakRoomSlot={breakRoomSlot}
        ambianceAnimations={ambianceAnimations}
        focusedOfficeId={focusedOfficeId}
        onSelectOffice={onSelectOffice}
        onSelectAgent={onSelectAgent}
        onCreateAt={onCreateAt}
        cameraCommands={cameraCommands}
        ceo={ceo}
        activities={activities}
        offline={offline}
        agentFlags={agentFlags}
        selectedAgentId={selectedAgentId}
        now={now}
      />
    </Canvas>
  );
}
