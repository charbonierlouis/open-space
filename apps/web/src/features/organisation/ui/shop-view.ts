import {
  profileCapabilities,
  type Capability,
  type RecruitmentCategory,
  type RecruitmentProfile,
} from "../domain/recruitment-catalogue";
import { avatarBackground } from "./office-cards-view";

/** Carte de la boutique : ce qu'elle affiche d'un profil du catalogue. */
export interface ShopCard {
  readonly id: string;
  readonly name: string;
  readonly initial: string;
  readonly color: string;
  readonly avatarBackground: string;
  /** Métier en mots simples. */
  readonly jobTitle: string;
  readonly description: string;
  readonly category: RecruitmentCategory;
  /** « Ce qu'elle / il sait faire » (titre accordé). */
  readonly capabilitiesTitle: string;
  /** Ce qu'il sait faire, dérivé des outils du profil, avec ses libellés. */
  readonly capabilities: readonly ShopCapability[];
  /** Mise en garde honnête (#12) sur les commandes, courte ; `null` si le profil n'en lance pas. */
  readonly commandsNote: string | null;
}

/** Une capacité telle qu'affichée : le domaine donne la famille, l'interface le libellé. */
export interface ShopCapability extends Capability {
  readonly label: string;
}

export function capabilitiesTitle(pronoun: RecruitmentProfile["pronoun"]): string {
  return `Ce qu'${pronoun === "elle" ? "elle" : "il"} sait faire`;
}

function capabilityLabel(kind: Capability["kind"], editsFiles: boolean): string {
  switch (kind) {
    case "read":
      return "Lit votre projet";
    case "edit":
      return "Modifie vos fichiers";
    case "commands":
      // Sans modification de fichiers, les commandes sont celles d'un testeur.
      return editsFiles ? "Lance des commandes" : "Lance les tests";
    case "other":
      return "Autres actions";
  }
}

/** Une commande approuvée n'est pas confinée : elle a les droits de l'utilisateur (bac à sable : #33). */
const COMMANDS_NOTE = "Une commande approuvée s'exécute avec vos droits (bac à sable prévu : #33).";

/** Légende de l'icône « main » (affichée à côté d'une main ambre). */
export const PERMISSION_LEGEND = "= l'agent vous demande la permission à chaque fois";

/**
 * Légende honnête de #12 : le bridge n'a pas de liste blanche, ce que la carte annonce est un usage
 * prévu, pas un plafond.
 */
export const SAFETY_FOOTNOTE =
  "Tout outil autre que la lecture demande votre accord, à chaque usage. Une commande approuvée s'exécute avec vos droits (bac à sable prévu : #33).";

export function shopCards(profiles: readonly RecruitmentProfile[]): ShopCard[] {
  return profiles.map((profile) => {
    const editsFiles = profileCapabilities(profile).some(
      (capability) => capability.kind === "edit",
    );
    const capabilities = profileCapabilities(profile).map((capability) => ({
      ...capability,
      label: capabilityLabel(capability.kind, editsFiles),
    }));
    const color = profile.draft.appearance.color;
    return {
      id: profile.id,
      name: profile.draft.name,
      initial: profile.draft.name.trim().charAt(0).toLocaleUpperCase("fr") || "?",
      color,
      avatarBackground: avatarBackground(color),
      jobTitle: profile.jobTitle,
      description: profile.description,
      category: profile.category,
      capabilitiesTitle: capabilitiesTitle(profile.pronoun),
      capabilities,
      commandsNote: capabilities.some((capability) => capability.kind === "commands")
        ? COMMANDS_NOTE
        : null,
    };
  });
}

export type ShopFilter = "all" | RecruitmentCategory;

export const SHOP_FILTERS: readonly { readonly id: ShopFilter; readonly label: string }[] = [
  { id: "all", label: "Tous" },
  { id: "development", label: "Développement" },
  { id: "quality", label: "Qualité" },
  { id: "writing", label: "Rédaction" },
];

export function filterCards(cards: readonly ShopCard[], filter: ShopFilter): ShopCard[] {
  return filter === "all" ? [...cards] : cards.filter((card) => card.category === filter);
}

/** Annonce vocale du résultat d'un filtre. */
export function filterAnnouncement(count: number): string {
  if (count === 0) return "Aucun agent dans cette catégorie";
  return count === 1 ? "1 agent affiché" : `${count} agents affichés`;
}

/** « Créer mon agent » n'appartient à aucun métier : elle n'apparaît que dans « Tous ». */
export function showCreateCard(filter: ShopFilter): boolean {
  return filter === "all";
}
