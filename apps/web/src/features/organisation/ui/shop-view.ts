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
  /** « Ce qu'il sait faire », dérivé des outils du profil. */
  readonly capabilities: readonly Capability[];
  /** Mise en garde honnête (#12) sur les commandes, courte ; `null` si le profil n'en lance pas. */
  readonly commandsNote: string | null;
}

/** Une commande approuvée n'est pas confinée : elle a les droits de l'utilisateur (bac à sable : #33). */
export const COMMANDS_NOTE =
  "Une commande approuvée s'exécute avec vos droits (bac à sable prévu : #33).";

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
    const capabilities = profileCapabilities(profile);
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
