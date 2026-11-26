"use client";

import { useMemo } from "react";
import {
  INITIAL_ORGANISATION_STATE,
  selectFreeSlots,
} from "@/features/organisation/application/organisation-session";
import type { FloorSlot } from "@/features/organisation/domain/floor-slot";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import type { CameraCommandChannel } from "@/features/office-scene/domain/camera-commands";
import { OfficeSceneBackdrop } from "@/features/office-scene/ui/office-scene-backdrop";
import { toOfficeRooms } from "./to-office-rooms";

/**
 * Composition Organisation → scène : lit les bureaux et agents stockés, les traduit en modèle de
 * la scène (qui ignore Organisation) et relie le clic sur une pièce au ciblage du bureau. Sans
 * données (chargement, API indisponible, aucun bureau), la scène affiche le bureau par défaut.
 */
export function OfficeFloor({
  cameraCommands,
  onCreateAt,
}: {
  cameraCommands?: CameraCommandChannel;
  /** Clic sur « Nouvelle pièce ici » d'un emplacement libre. */
  onCreateAt?: (slot: FloorSlot) => void;
}) {
  const organisation = useOrganisation();
  const { offices, agentsByOffice, focusedOfficeId, focusOffice } = organisation;
  const rooms = useMemo(() => toOfficeRooms(offices, agentsByOffice), [offices, agentsByOffice]);
  // Cellules proposées autour du bâtiment : déduites des bureaux de l'état (aucun appel réseau).
  // Pas de bureau stocké (chargement, API indisponible) : aucune, la scène montre le bureau par défaut.
  const freeSlots = useMemo(
    () => (offices.length > 0 ? selectFreeSlots({ ...INITIAL_ORGANISATION_STATE, offices }) : []),
    [offices],
  );
  return (
    <OfficeSceneBackdrop
      rooms={rooms}
      focusedOfficeId={focusedOfficeId}
      onSelectOffice={focusOffice}
      freeSlots={freeSlots}
      onCreateAt={onCreateAt}
      cameraCommands={cameraCommands}
    />
  );
}
