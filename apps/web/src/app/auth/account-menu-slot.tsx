"use client";

import type { RefObject } from "react";
import { AccountMenu } from "@/features/organisation/ui/account-menu";
import { accountMenuView } from "@/features/organisation/ui/account-menu-view";
import { useCompany } from "@/features/organisation/ui/company-provider";
import { useAuthMode } from "./auth-mode-context";
import { ClerkAccountMenu } from "./clerk-account-menu";

/**
 * Bouton de compte (barre du bas ou en-tête), selon le mode : Clerk (avatar, déconnexion), développement sans
 * Clerk (mode annoncé, pas de compte), rien quand rien n'est configuré (aucune page n'est servie).
 */
export function AccountMenuSlot({
  onOpenComputerSettings,
  triggerRef,
  variant,
}: {
  onOpenComputerSettings: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  variant: "bar" | "header";
}) {
  const mode = useAuthMode();
  const { state } = useCompany();
  const companyName = state.status === "ready" ? state.company.name : null;
  if (mode === "clerk") {
    return (
      <ClerkAccountMenu
        companyName={companyName}
        onOpenComputerSettings={onOpenComputerSettings}
        triggerRef={triggerRef}
        variant={variant}
      />
    );
  }
  if (mode === "dev-user") {
    return (
      <AccountMenu
        view={accountMenuView({ mode: "dev-user", identity: null, companyName })}
        imageUrl={null}
        onPick={onOpenComputerSettings}
        triggerRef={triggerRef}
        variant={variant}
      />
    );
  }
  return null;
}
