"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { FitIcon, MinusIcon, PlusIcon } from "@/shared/ui/icons";
import type { CameraCommandChannel } from "../domain/camera-commands";

function CameraButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-11 items-center justify-center rounded-[14px] bg-white text-[#1C1B22] shadow-[0_2px_12px_rgba(28,27,34,0.2)] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] enabled:hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

/**
 * Boutons flottants de la caméra : zoom +, zoom −, voir tout l'étage. Désactivés tant que la scène
 * (chargée à la demande) n'est pas abonnée au canal : une commande n'aurait aucun effet. Masqués
 * si la scène a échoué.
 */
export function CameraControls({
  commands,
  onFit,
}: {
  commands: CameraCommandChannel;
  /** Remplace `commands.fit` quand « tout l'étage » demande aussi autre chose (ex. quitter le bureau ciblé). */
  onFit?: () => void;
}) {
  const ready = useSyncExternalStore(commands.onReadyChange, commands.isReady, () => false);
  const failed = useSyncExternalStore(commands.onReadyChange, commands.hasFailed, () => false);
  // Scène en échec : les boutons n'auront jamais d'effet, on ne les laisse pas désactivés à vie.
  if (failed) return null;
  return (
    <div role="group" aria-label="Caméra" className="flex flex-col gap-2">
      <CameraButton label="Zoomer" disabled={!ready} onClick={commands.zoomIn}>
        <PlusIcon />
      </CameraButton>
      <CameraButton label="Dézoomer" disabled={!ready} onClick={commands.zoomOut}>
        <MinusIcon />
      </CameraButton>
      <CameraButton label="Voir tout l'étage" disabled={!ready} onClick={onFit ?? commands.fit}>
        <FitIcon />
      </CameraButton>
    </div>
  );
}
