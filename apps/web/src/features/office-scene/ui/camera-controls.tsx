"use client";

import type { ReactNode } from "react";
import { FitIcon, MinusIcon, PlusIcon } from "@/shared/ui/icons";
import type { CameraCommands } from "../domain/camera-commands";

function CameraButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-11 items-center justify-center rounded-[14px] bg-white text-[#1C1B22] shadow-[0_2px_12px_rgba(28,27,34,0.2)] hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      {children}
    </button>
  );
}

/** Boutons flottants de la caméra : zoom +, zoom −, voir tout l'étage. */
export function CameraControls({
  commands,
  onFit,
}: {
  commands: CameraCommands;
  /** Remplace `commands.fit` quand « tout l'étage » demande aussi autre chose (ex. quitter le bureau ciblé). */
  onFit?: () => void;
}) {
  return (
    <div role="group" aria-label="Caméra" className="flex flex-col gap-2">
      <CameraButton label="Zoomer" onClick={commands.zoomIn}>
        <PlusIcon />
      </CameraButton>
      <CameraButton label="Dézoomer" onClick={commands.zoomOut}>
        <MinusIcon />
      </CameraButton>
      <CameraButton label="Voir tout l'étage" onClick={onFit ?? commands.fit}>
        <FitIcon />
      </CameraButton>
    </div>
  );
}
