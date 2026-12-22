"use client";

import { useClerk, useUser } from "@clerk/nextjs";
import type { RefObject } from "react";
import { AccountMenu } from "@/features/organisation/ui/account-menu";
import { accountMenuView, type AccountMenuKey } from "@/features/organisation/ui/account-menu-view";
import { SIGN_IN_PATH } from "./access-decision";

/** Menu du compte branché sur Clerk : avatar, nom et e-mail de l'utilisateur, compte et déconnexion. */
export function ClerkAccountMenu({
  companyName,
  onOpenComputerSettings,
  onOpenWorkflows,
  onOpenDeliverables,
  onOpenTools,
  triggerRef,
}: {
  companyName: string | null;
  onOpenComputerSettings: () => void;
  onOpenWorkflows: () => void;
  onOpenDeliverables: () => void;
  onOpenTools: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const { isLoaded, user } = useUser();
  const clerk = useClerk();
  // Identité pas encore chargée : un rond neutre, sans menu (ni faux « mode développement »).
  if (!isLoaded || !user) {
    return <span aria-hidden="true" className="size-12 rounded-2xl bg-surface/70" />;
  }
  const view = accountMenuView({
    mode: "clerk",
    identity: {
      name: user.fullName ?? "",
      email: user.primaryEmailAddress?.emailAddress ?? "",
      imageUrl: user.hasImage ? user.imageUrl : null,
    },
    companyName,
  });
  const pick = (key: AccountMenuKey) => {
    if (key === "manage") clerk.openUserProfile();
    else if (key === "signOut") void clerk.signOut({ redirectUrl: SIGN_IN_PATH });
    else if (key === "workflows") onOpenWorkflows();
    else if (key === "deliverables") onOpenDeliverables();
    else if (key === "tools") onOpenTools();
    else onOpenComputerSettings();
  };
  return (
    <AccountMenu
      view={view}
      imageUrl={user.hasImage ? user.imageUrl : null}
      onPick={pick}
      triggerRef={triggerRef}
    />
  );
}
