"use client";

import { useMemo } from "react";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import type { CameraCommandChannel } from "@/features/office-scene/domain/camera-commands";
import { OfficeSceneBackdrop } from "@/features/office-scene/ui/office-scene-backdrop";
import { toOfficeRooms } from "./to-office-rooms";

/**
 * Composition Organisation → scène : lit les bureaux et agents stockés, les traduit en modèle de
 * la scène (qui ignore Organisation) et relie le clic sur une pièce au ciblage du bureau. Sans
 * données (chargement, API indisponible, aucun bureau), la scène affiche le bureau par défaut.
 */
export function OfficeFloor({ cameraCommands }: { cameraCommands?: CameraCommandChannel }) {
  const { offices, agentsByOffice, focusedOfficeId, focusOffice } = useOrganisation();
  const rooms = useMemo(() => toOfficeRooms(offices, agentsByOffice), [offices, agentsByOffice]);
  return (
    <OfficeSceneBackdrop
      rooms={rooms}
      focusedOfficeId={focusedOfficeId}
      onSelectOffice={focusOffice}
      cameraCommands={cameraCommands}
    />
  );
}
