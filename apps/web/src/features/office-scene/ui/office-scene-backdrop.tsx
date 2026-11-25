"use client";

import dynamic from "next/dynamic";
import type { OfficeSceneProps } from "./office-scene";
import { OfficeSceneErrorBoundary } from "./office-scene-error-boundary";

// three / R3F ne s'exécutent que dans le navigateur (WebGL) : pas de rendu serveur, et le bundle de
// la scène est chargé à part du HTML statique de la page.
const OfficeScene = dynamic(() => import("./office-scene").then((m) => m.OfficeScene), {
  ssr: false,
});

/**
 * Scène du bureau en plein écran, derrière le contenu de la page. Décorative pour l'instant :
 * masquée aux technologies d'assistance, le texte de la page porte l'information.
 */
export function OfficeSceneBackdrop(props: OfficeSceneProps) {
  return (
    <div aria-hidden="true" className="fixed inset-0 z-0 bg-[#2E2A45]">
      <OfficeSceneErrorBoundary onError={props.cameraCommands?.reportFailure}>
        <OfficeScene {...props} />
      </OfficeSceneErrorBoundary>
    </div>
  );
}
