import { DEVICE_PAIRING_NOTE } from "./welcome-view";

export interface AccountIdentity {
  readonly name: string;
  readonly email: string;
  /** Avatar fourni par Clerk ; `null` : initiales. */
  readonly imageUrl: string | null;
}

export type AccountMenuKey =
  "manage" | "workflows" | "deliverables" | "tools" | "computer" | "signOut";

export interface AccountMenuItem {
  readonly key: AccountMenuKey;
  readonly label: string;
  readonly danger: boolean;
}

export interface AccountMenuView {
  readonly triggerLabel: string;
  readonly header: { readonly name: string; readonly detail: string; readonly initials: string };
  readonly companyLine: string;
  readonly items: readonly AccountMenuItem[];
  readonly deviceNote: string;
}

/** Initiales d'un nom : première lettre des deux premiers mots, en majuscules (« ? » si vide). */
export function initialsOf(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "")
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase());
  return letters.length > 0 ? letters.join("") : "?";
}

/**
 * Menu du compte. Avec Clerk : identité, gestion du compte et déconnexion. Développement sans
 * Clerk : pas de compte, le mode est dit à la place de l'identité.
 */
export function accountMenuView(input: {
  mode: "clerk" | "dev-user";
  identity: AccountIdentity | null;
  companyName: string | null;
}): AccountMenuView {
  const { mode, identity, companyName } = input;
  const computer: AccountMenuItem = {
    key: "computer",
    label: "Ordinateur relié sur cet appareil : réglages",
    danger: false,
  };
  const workflows: AccountMenuItem = { key: "workflows", label: "Mes workflows", danger: false };
  const deliverables: AccountMenuItem = { key: "deliverables", label: "Livrables", danger: false };
  const tools: AccountMenuItem = { key: "tools", label: "Outils de l'entreprise", danger: false };
  const base = {
    triggerLabel: "Mon compte",
    companyLine: companyName === null ? "Mon entreprise" : `Mon entreprise · « ${companyName} »`,
    deviceNote: DEVICE_PAIRING_NOTE,
  };
  if (mode === "dev-user" || identity === null) {
    return {
      ...base,
      header: {
        name: "Mode développement",
        detail: "Sans Clerk (OPEN_SPACE_DEV_USER_ID)",
        initials: "DEV",
      },
      items: [workflows, deliverables, tools, computer],
    };
  }
  const name = identity.name.trim() === "" ? identity.email : identity.name;
  return {
    ...base,
    header: { name, detail: identity.email, initials: initialsOf(name) },
    items: [
      { key: "manage", label: "Gérer mon compte", danger: false },
      workflows,
      deliverables,
      tools,
      computer,
      { key: "signOut", label: "Se déconnecter", danger: true },
    ],
  };
}
