"use client";

import { useEffect, useMemo, useState } from "react";
import {
  freeSlots as findFreeSlots,
  type FloorSlot,
} from "@/features/organisation/domain/floor-slot";
import { occupiedSlots } from "@/features/organisation/domain/break-room";
import {
  useOrganisation,
  useOrganisationSession,
} from "@/features/organisation/ui/organisation-provider";
import type { CameraCommandChannel } from "@/features/office-scene/domain/camera-commands";
import { OfficeSceneBackdrop } from "@/features/office-scene/ui/office-scene-backdrop";
import { browserDrivingAgentIds } from "@/features/agent-sessions/domain/browser-session";
import { countDistributedToday } from "@/features/organisation/domain/ceo-activity";
import { useAmbianceSetting } from "@/features/settings/ui/ambiance-provider";
import { AgentStatusList } from "@/features/office-scene/ui/agent-status-list";
import { agentBubbles } from "@/features/office-scene/domain/agent-bubble";
import { computeFloorPlan } from "@/features/office-scene/domain/floor-plan";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { keepFloorFresh } from "./floor-refresh";
import { isBridgeOffline, toAgentFlags } from "./to-scene-status";
import { useDayClock } from "./my-day-provider";
import { useCeoStage } from "./use-ceo-stage";
import { useLiveWork } from "./live-work-provider";
import { toOfficeRooms } from "./to-office-rooms";
import {
  nextPermissionExpiry,
  sameSceneActivities,
  toSceneActivities,
} from "./to-scene-activities";
import { nextDoneExpiry } from "@/features/agent-sessions/domain/live-activity";
import type { PermissionRequest } from "@/features/agent-sessions/domain/session-events";

/** `toSceneActivities`, avec la même identité tant que les activités affichées sont les mêmes. */
function useStableActivities(
  board: Parameters<typeof toSceneActivities>[0],
  permissions: readonly PermissionRequest[],
) {
  // Une demande d'accord ou une pastille « Terminé » expire sans événement : un minuteur réveille la
  // scène à la prochaine échéance (jamais un tic par seconde).
  const [now, setNow] = useState(() => Date.now());
  const expiry = [nextPermissionExpiry(permissions, now), nextDoneExpiry(board, now)].reduce<
    number | null
  >((soonest, at) => (at === null || (soonest !== null && soonest <= at) ? soonest : at), null);
  useEffect(() => {
    if (expiry === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, expiry - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [expiry]);
  const next = toSceneActivities(board, permissions, now);
  const [kept, setKept] = useState(next);
  // Dérivé pendant le rendu : l'état ne change (et la scène ne se redessine) que si l'affichage change.
  if (!sameSceneActivities(kept, next)) setKept(next);
  return kept;
}

/**
 * Composition Organisation → scène : lit les bureaux et agents stockés, les traduit en modèle de
 * la scène (qui ignore Organisation) et relie le clic sur une pièce au ciblage du bureau. Sans
 * données (chargement, API indisponible, aucun bureau), la scène affiche le bureau par défaut.
 */
export function OfficeFloor({
  cameraCommands,
  onCreateAt,
  onSelectAgent,
  selectedAgentId = null,
}: {
  cameraCommands?: CameraCommandChannel;
  /** Clic sur « Nouvelle pièce ici » d'un emplacement libre. */
  onCreateAt?: (slot: FloorSlot) => void;
  /** Clic sur un agent (avatar, bulle d'activité ou d'écran partagé) : ouvre son panneau. */
  onSelectAgent?: (agentId: string) => void;
  /** Agent dont le panneau est ouvert : mis en évidence dans la scène. */
  selectedAgentId?: string | null;
}) {
  const organisation = useOrganisation();
  // Tâches créées hors de l'onglet : l'écran du CEO les compte sans recharger la page (#254).
  const session = useOrganisationSession();
  useEffect(() => keepFloorFresh(session, document), [session]);
  // « Animations d'ambiance » (#245) : s'applique sans recharger.
  const { enabled: ambianceAnimations } = useAmbianceSetting();
  // L'heure de « Ma journée » : la lumière de l'étage la suit (cosmétique, #15).
  // Pas de 5 minutes : l'étage ne se redessine pas à chaque minute de la barre du haut.
  const dayNow = useDayClock(5 * 60_000);
  const { offices, breakRoom, agentsByOffice, focusedOfficeId, focusOffice, tasks } = organisation;
  // Les agents qui pilotent un navigateur portent un indicateur d'écran partagé sur leur poste.
  const { browsers, activities, permissions, ceo: ceoDecisions, usage } = useLiveWork();
  const offline = isBridgeOffline(useSharedBridgeConnection().state);
  const usagePaused = usage.state.pause !== null;
  const agentFlags = useMemo(
    () => toAgentFlags(tasks, offices, usagePaused),
    [tasks, offices, usagePaused],
  );
  // Le CEO du bureau d'honneur (#89) : il lit pendant qu'il décide, puis fait un geste vers l'agent choisi.
  const ceoStage = useCeoStage(ceoDecisions.requests);
  // L'horloge avance d'une minute à l'autre : le compteur repart de zéro à minuit.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const distributedToday = useMemo(() => countDistributedToday(tasks, now), [tasks, now]);
  const ceo = useMemo(() => ({ stage: ceoStage, distributedToday }), [ceoStage, distributedToday]);
  // Clé stable : une image du navigateur (jusqu'à 8 par seconde) ne doit pas recalculer la scène.
  const sharingKey = [...browserDrivingAgentIds(browsers)].sort().join("\u0000");
  const sharing = useMemo(
    () => new Set(sharingKey === "" ? [] : sharingKey.split("\u0000")),
    [sharingKey],
  );
  // Ce que fait chaque agent (#8) : l'avatar prend la pose de son activité en direct. Identité stable
  // tant que rien d'affiché ne change : un nouveau message de l'agent ne redessine pas la scène.
  const sceneActivities = useStableActivities(activities, permissions);
  const rooms = useMemo(
    () => toOfficeRooms(offices, agentsByOffice, sharing),
    [offices, agentsByOffice, sharing],
  );
  // Le même calcul que la scène, pour les lecteurs d'écran (la vue 3D leur est masquée).
  const statuses = useMemo(
    () =>
      agentBubbles(computeFloorPlan(rooms), sceneActivities, {
        offline,
        flags: agentFlags,
        ceoStage: ceoStage.mode,
      }),
    [rooms, sceneActivities, offline, agentFlags, ceoStage.mode],
  );
  // Cellules proposées autour du bâtiment : déduites des bureaux de l'état (aucun appel réseau).
  // Pas de bureau stocké (chargement, API indisponible) : aucune, la scène montre le bureau par défaut.
  const freeSlots = useMemo(
    () => (offices.length > 0 ? findFreeSlots(occupiedSlots(offices, breakRoom)) : []),
    [offices, breakRoom],
  );
  return (
    <>
      <AgentStatusList entries={statuses} />
      <OfficeSceneBackdrop
        rooms={rooms}
        focusedOfficeId={focusedOfficeId}
        onSelectOffice={focusOffice}
        freeSlots={freeSlots}
        breakRoomSlot={breakRoom?.slot ?? null}
        ambianceAnimations={ambianceAnimations}
        onCreateAt={onCreateAt}
        onSelectAgent={onSelectAgent}
        activities={sceneActivities}
        selectedAgentId={selectedAgentId}
        cameraCommands={cameraCommands}
        ceo={ceo}
        now={dayNow}
        offline={offline}
        agentFlags={agentFlags}
      />
    </>
  );
}
