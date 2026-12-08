"use client";

import { useMemo } from "react";
import {
  freeSlots as findFreeSlots,
  type FloorSlot,
} from "@/features/organisation/domain/floor-slot";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import type { CameraCommandChannel } from "@/features/office-scene/domain/camera-commands";
import { OfficeSceneBackdrop } from "@/features/office-scene/ui/office-scene-backdrop";
import { browserDrivingAgentIds } from "@/features/agent-sessions/domain/browser-session";
import { useLiveWork } from "./live-work-provider";
import { toOfficeRooms } from "./to-office-rooms";

/**
 * Composition Organisation → scène : lit les bureaux et agents stockés, les traduit en modèle de
 * la scène (qui ignore Organisation) et relie le clic sur une pièce au ciblage du bureau. Sans
 * données (chargement, API indisponible, aucun bureau), la scène affiche le bureau par défaut.
 */
export function OfficeFloor({
  cameraCommands,
  onCreateAt,
  onSelectAgent,
}: {
  cameraCommands?: CameraCommandChannel;
  /** Clic sur « Nouvelle pièce ici » d'un emplacement libre. */
  onCreateAt?: (slot: FloorSlot) => void;
  /** Clic sur l'indicateur d'écran partagé d'un agent : ouvre son panneau. */
  onSelectAgent?: (agentId: string) => void;
}) {
  const organisation = useOrganisation();
  const { offices, agentsByOffice, focusedOfficeId, focusOffice } = organisation;
  // Les agents qui pilotent un navigateur portent un indicateur d'écran partagé sur leur poste.
  const { browsers } = useLiveWork();
  // Clé stable : une image du navigateur (jusqu'à 8 par seconde) ne doit pas recalculer la scène.
  const sharingKey = [...browserDrivingAgentIds(browsers)].sort().join("\u0000");
  const sharing = useMemo(
    () => new Set(sharingKey === "" ? [] : sharingKey.split("\u0000")),
    [sharingKey],
  );
  const rooms = useMemo(
    () => toOfficeRooms(offices, agentsByOffice, sharing),
    [offices, agentsByOffice, sharing],
  );
  // Cellules proposées autour du bâtiment : déduites des bureaux de l'état (aucun appel réseau).
  // Pas de bureau stocké (chargement, API indisponible) : aucune, la scène montre le bureau par défaut.
  const freeSlots = useMemo(
    () => (offices.length > 0 ? findFreeSlots(offices.map((office) => office.slot)) : []),
    [offices],
  );
  return (
    <OfficeSceneBackdrop
      rooms={rooms}
      focusedOfficeId={focusedOfficeId}
      onSelectOffice={focusOffice}
      freeSlots={freeSlots}
      onCreateAt={onCreateAt}
      onSelectAgent={onSelectAgent}
      cameraCommands={cameraCommands}
    />
  );
}
