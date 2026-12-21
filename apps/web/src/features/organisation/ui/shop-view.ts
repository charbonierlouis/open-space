import type { Agent } from "../domain/agent";
import { forbiddenCapabilities } from "../domain/tool-policy";
import {
  profileCapabilities,
  type Capability,
  type RecruitmentCategory,
  type RecruitmentProfile,
} from "../domain/recruitment-catalogue";
import { avatarBackground } from "./office-cards-view";
import { CAPABILITY_LABELS } from "./capability-labels";

/** Carte de la boutique : ce qu'elle affiche d'un profil du catalogue. */
export interface ShopCard {
  readonly id: string;
  readonly name: string;
  readonly initial: string;
  readonly color: string;
  readonly avatarBackground: string;
  /** Rôle de l'agent une fois embauché : le même intitulé que dans « Mon équipe » (#263). */
  readonly role: string;
  readonly description: string;
  readonly category: RecruitmentProfile["category"];
  /** Profil créé par l'utilisateur : porte le badge « Créé par vous ». */
  readonly createdByUser: boolean;
  /** « Ce qu'elle / il sait faire » (titre accordé). */
  readonly capabilitiesTitle: string;
  /** Ce qu'il sait faire, dérivé des capacités du profil, avec ses libellés. */
  readonly capabilities: readonly ShopCapability[];
  /** Ce qu'il fait sans demander, ce qu'il demandera avant de faire, et l'accord pour le reste. */
  readonly permissions: PermissionSections;
  /** Mise en garde honnête (#12) sur les commandes, courte ; `null` si le profil n'en lance pas. */
  readonly commandsNote: string | null;
  /** Ce profil a déjà un agent dans l'entreprise : badge « Déjà embauché », embauche désactivée. */
  readonly hired: boolean;
  /** Raison annoncée (reliée au bouton par `aria-describedby`) ; `null` si embauchable. */
  readonly hiredReason: string | null;
}

/** Une capacité telle qu'affichée : le domaine donne la famille, l'interface le libellé. */
export interface ShopCapability extends Capability {
  readonly label: string;
}

export function capabilitiesTitle(pronoun: RecruitmentProfile["pronoun"]): string {
  if (pronoun === "neutre") return "Ce qu'il ou elle sait faire";
  return `Ce qu'${pronoun === "elle" ? "elle" : "il"} sait faire`;
}

/** Une section de permissions : titre accordé et libellés des capacités. */
export interface PermissionSection {
  readonly title: string;
  readonly labels: readonly string[];
}

export interface PermissionSections {
  /** Ce qui est fait sans demander (la lecture) ; `null` si rien. */
  readonly free: PermissionSection | null;
  /** Ce qui sera demandé avant chaque usage ; `null` si rien. */
  readonly ask: PermissionSection | null;
  /** Ce qui est interdit (« Jamais »), sans demande ; `null` si tout est permis. */
  readonly never: PermissionSection | null;
  /** Promesse valable pour tout le reste : l'interdit est refusé d'office, jamais proposé. */
  readonly closing: string;
}

/**
 * Promesse « jamais » honnête : une commande approuvée n'est pas confinée (elle peut écrire ou
 * appeler le réseau), et les outils reliés (connecteurs) ont leur propre accès.
 */
function closingOf(runsCommands: boolean): string {
  return [
    "Ce qu'il ou elle ne fera jamais est refusé d'office : aucune demande ne vous est posée.",
    ...(runsCommands
      ? [
          "Cela vaut sauf au travers d'une commande que vous approuvez : elle s'exécute avec vos droits.",
        ]
      : []),
    "Les outils reliés (connecteurs) suivent leur propre accès.",
  ].join(" ");
}

/**
 * Permissions (#69) : ce qui est fait sans demander, ce qui demande l'accord, et ce qui est interdit
 * (capacités non cochées), refusé d'office sans demande.
 */
export function permissionSections(
  capabilities: readonly ShopCapability[],
  pronoun: RecruitmentProfile["pronoun"],
): PermissionSections {
  const who = pronoun === "neutre" ? "il ou elle" : pronoun;
  const labelsOf = (asksFirst: boolean) =>
    capabilities
      .filter((capability) => capability.asksFirst === asksFirst)
      .map(({ label }) => label);
  const never = forbiddenCapabilities(capabilities.map((capability) => capability.kind));
  const free = labelsOf(false);
  const ask = labelsOf(true);
  return {
    free:
      free.length === 0 ? null : { title: `Ce qu'${who} fait sans vous demander`, labels: free },
    ask:
      ask.length === 0
        ? null
        : { title: `Ce qu'${who} vous demandera avant de faire`, labels: ask },
    never:
      never.length === 0
        ? null
        : {
            title: `Ce qu'${who} ne fera jamais`,
            labels: never.map((kind) => CAPABILITY_LABELS[kind]),
          },
    closing: closingOf(capabilities.some((capability) => capability.kind === "commands")),
  };
}

function capabilityLabel(kind: Capability["kind"], editsFiles: boolean): string {
  switch (kind) {
    case "read":
      return "Lit votre projet";
    case "edit":
      return "Modifie vos fichiers";
    case "commands":
      // Sans modification de fichiers, les commandes sont celles d'une vérification (git, tests).
      return editsFiles ? "Lance des commandes" : "Lance des commandes (git, tests)";
    case "web":
      return "Consulte des sites web";
  }
}

/** Une commande approuvée n'est pas confinée : elle a les droits de l'utilisateur (bac à sable : #33). */
const COMMANDS_NOTE = "Une commande approuvée s'exécute avec vos droits (bac à sable prévu : #33).";

/** Légende de l'icône « main » (affichée à côté d'une main ambre). */
export const PERMISSION_LEGEND = "= l'agent vous demande la permission à chaque fois";

/**
 * Légende des cartes (#12, #69) : ce qui est coché demande l'accord à chaque usage, ce qui ne l'est
 * pas est refusé d'office.
 */
export const SAFETY_FOOTNOTE =
  "Tout outil autre que la lecture demande votre accord, à chaque usage ; ce qui n'est pas prévu est refusé d'office. Un agent embauché avant les permissions n'est pas restreint (signalé dans « Mon équipe »). Une commande approuvée s'exécute avec vos droits (bac à sable prévu : #33).";

/** Profils (catalogue ou personnalisés) qui ont déjà un agent, où qu'il soit installé (#299, #300). */
export function hiredProfileIds(agents: readonly Pick<Agent, "profileId">[]): ReadonlySet<string> {
  return new Set(agents.flatMap((agent) => (agent.profileId === null ? [] : [agent.profileId])));
}

export function shopCards(
  profiles: readonly RecruitmentProfile[],
  hiredIds: ReadonlySet<string> = new Set(),
): ShopCard[] {
  return profiles.map((profile) => {
    const hired = hiredIds.has(profile.id);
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
      role: profile.draft.role,
      description: profile.description,
      category: profile.category,
      createdByUser: profile.createdByUser === true,
      capabilitiesTitle: capabilitiesTitle(profile.pronoun),
      capabilities,
      permissions: permissionSections(capabilities, profile.pronoun),
      commandsNote: capabilities.some((capability) => capability.kind === "commands")
        ? COMMANDS_NOTE
        : null,
      hired,
      hiredReason: hired
        ? `${profile.draft.name} est déjà dans votre équipe : un profil ne s'embauche qu'une fois.`
        : null,
    };
  });
}

export type ShopFilter = "all" | "mine" | RecruitmentCategory;

export const SHOP_FILTERS: readonly { readonly id: ShopFilter; readonly label: string }[] = [
  { id: "all", label: "Tous" },
  { id: "mine", label: "Mes agents" },
  { id: "development", label: "Développement" },
  { id: "quality", label: "Qualité" },
  { id: "writing", label: "Rédaction" },
  { id: "leadership", label: "Direction" },
  { id: "product", label: "Produit" },
  { id: "content-creation", label: "Création de contenu" },
];

export function filterCards(cards: readonly ShopCard[], filter: ShopFilter): ShopCard[] {
  if (filter === "all") return [...cards];
  if (filter === "mine") return cards.filter((card) => card.createdByUser);
  return cards.filter((card) => card.category === filter);
}

/** Sections affichées : « Mes agents » (créés par vous) puis le catalogue, selon le filtre. */
export function splitSections(
  cards: readonly ShopCard[],
  filter: ShopFilter,
): { mine: ShopCard[]; catalogue: ShopCard[] } {
  const shown = filterCards(cards, filter);
  return {
    mine: shown.filter((card) => card.createdByUser),
    catalogue: shown.filter((card) => !card.createdByUser),
  };
}

/** Annonce vocale du résultat d'un filtre. */
export function filterAnnouncement(count: number): string {
  if (count === 0) return "Aucun agent dans cette catégorie";
  return count === 1 ? "1 agent affiché" : `${count} agents affichés`;
}

/** « Créer un agent » n'appartient à aucun métier : elle ouvre « Mes agents » (dans « Tous » aussi). */
export function showCreateCard(filter: ShopFilter): boolean {
  return filter === "all" || filter === "mine";
}

/** Onglets de la boutique (#75) : les agents à embaucher, puis les workflows (par défaut et les miens). */
export type ShopTab = "agents" | "workflows";

export const SHOP_TABS: readonly { readonly id: ShopTab; readonly label: string }[] = [
  { id: "agents", label: "Agents" },
  { id: "workflows", label: "Workflows" },
];

export const INITIAL_SHOP_TAB: ShopTab = "agents";
