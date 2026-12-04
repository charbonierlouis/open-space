"use client";

import type { RefObject } from "react";
import { AccountMenu } from "@/features/organisation/ui/account-menu";
import { accountMenuView } from "@/features/organisation/ui/account-menu-view";
import { useCompany } from "@/features/organisation/ui/company-provider";
import { useAuthMode } from "./auth-mode-context";
import { ClerkAccountMenu } from "./clerk-account-menu";

/**
 * Bouton de compte de l'en-tête, selon le mode : Clerk (avatar, déconnexion), développement sans
 * Clerk (mode annoncé, pas de compte), rien quand rien n'est configuré (aucune page n'est servie).
 */
export function AccountMenuSlot({
  onOpenComputerSettings,
  onOpenWorkflows,
  onOpenDeliverables,
  onOpenTools,
  triggerRef,
}: {
  onOpenComputerSettings: () => void;
  onOpenWorkflows: () => void;
  onOpenDeliverables: () => void;
  onOpenTools: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const mode = useAuthMode();
  const { state } = useCompany();
  const companyName = state.status === "ready" ? state.company.name : null;
  if (mode === "clerk") {
    return (
      <ClerkAccountMenu
        companyName={companyName}
        onOpenComputerSettings={onOpenComputerSettings}
        onOpenWorkflows={onOpenWorkflows}
        onOpenDeliverables={onOpenDeliverables}
        onOpenTools={onOpenTools}
        triggerRef={triggerRef}
      />
    );
  }
  if (mode === "dev-user") {
    return (
      <AccountMenu
        view={accountMenuView({ mode: "dev-user", identity: null, companyName })}
        imageUrl={null}
        onPick={(key) => {
          if (key === "workflows") onOpenWorkflows();
          else if (key === "deliverables") onOpenDeliverables();
          else if (key === "tools") onOpenTools();
          else onOpenComputerSettings();
        }}
        triggerRef={triggerRef}
      />
    );
  }
  return null;
}
