"use client";

import { useEffect, useReducer, useState, type MouseEvent, type ReactNode } from "react";
import { BridgeStatusPanel } from "@/features/bridge-connection/ui/bridge-status-panel";
import { createCameraCommands } from "@/features/office-scene/domain/camera-commands";
import { CameraControls } from "@/features/office-scene/ui/camera-controls";
import { FocusedOfficePill } from "@/features/organisation/ui/focused-office-pill";
import { OrganisationPanel } from "@/features/organisation/ui/organisation-panel";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { RecruitmentAgency } from "@/features/organisation/ui/recruitment-agency";
import { DeskIcon, GearIcon, LinkIcon, ShopIcon } from "@/shared/ui/icons";
import { ModalWindow } from "@/shared/ui/modal-window";
import { OfficeFloor } from "../office-floor";
import { ActionBar } from "./action-bar";
import { panelReducer, PANEL_VIEWS, type OpenPanel, type PanelId } from "./open-panel";
import { ShellHeader } from "./shell-header";

const PANEL_ICONS: Record<PanelId, { icon: ReactNode; className: string }> = {
  shop: { icon: <ShopIcon />, className: "bg-[#FEF3C7] text-[#B45309]" },
  offices: { icon: <DeskIcon />, className: "bg-[#E0E7FF] text-[#4338CA]" },
  connection: { icon: <LinkIcon />, className: "bg-[#CCFBF1] text-[#0F766E]" },
  settings: { icon: <GearIcon />, className: "bg-zinc-100 text-[#1C1B22]" },
};

function PanelContent({ panel }: { panel: PanelId }) {
  switch (panel) {
    case "shop":
      return <RecruitmentAgency alwaysOpen />;
    case "offices":
      return <OrganisationPanel />;
    case "connection":
      return <BridgeStatusPanel />;
    case "settings":
      return (
        <p className="text-sm text-[#5B5A66]">
          Les réglages arrivent bientôt. En attendant, le token d&apos;appairage et le port du
          bridge se règlent dans la fenêtre de connexion (la pastille « Ordinateur relié » de
          l&apos;en-tête).
        </p>
      );
  }
}

/**
 * Coque de la page : scène en plein écran, en-tête, barre d'actions, boutons de caméra et fenêtres.
 * Rien ne couvre la scène en dehors de ces barres. Une seule fenêtre est ouverte à la fois
 * (`panelReducer`) ; à la fermeture, le focus revient au bouton qui l'a ouverte.
 */
export function AppShell() {
  const { showFloor, focusedOfficeId } = useOrganisation();
  const [commands] = useState(createCameraCommands);
  const [openPanel, dispatch] = useReducer(panelReducer, null as OpenPanel);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);

  const open = (panel: PanelId) => (event: MouseEvent<HTMLElement>) => {
    setTrigger(event.currentTarget);
    dispatch({ type: "open", panel });
  };

  // Après la fermeture (fenêtre démontée), le focus retourne au déclencheur.
  useEffect(() => {
    if (openPanel === null) trigger?.focus();
  }, [openPanel, trigger]);

  const view = openPanel ? PANEL_VIEWS[openPanel] : null;
  const icon = openPanel ? PANEL_ICONS[openPanel] : null;

  return (
    <>
      <OfficeFloor cameraCommands={commands} />
      <ShellHeader onOpenConnection={open("connection")} onOpenSettings={open("settings")} />
      {focusedOfficeId !== null && (
        <div className="pointer-events-none fixed top-[5.25rem] left-6 z-20 flex max-w-[calc(100vw-3rem)] max-sm:left-3 max-sm:max-w-[calc(100vw-1.5rem)]">
          <div className="pointer-events-auto min-w-0">
            <FocusedOfficePill />
          </div>
        </div>
      )}
      <div className="fixed right-6 bottom-40 z-20 max-sm:right-3 sm:bottom-6">
        <CameraControls
          commands={commands}
          onFit={() => {
            showFloor();
            commands.fit();
          }}
        />
      </div>
      <ActionBar onOpenShop={open("shop")} onOpenOffices={open("offices")} />
      {openPanel && view && icon && (
        <ModalWindow
          key={openPanel}
          title={view.title}
          subtitle={view.subtitle}
          icon={icon.icon}
          iconClassName={icon.className}
          onClose={() => dispatch({ type: "close" })}
        >
          <PanelContent panel={openPanel} />
        </ModalWindow>
      )}
    </>
  );
}
