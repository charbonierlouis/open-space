import type { Ambiance } from "./ambiance";
import { err, ok, type Result } from "./result";

/**
 * Modèle d'entreprise (#84) : une entreprise toute prête, choisie selon son métier — des bureaux,
 * chacun avec une ambiance et des agents de la boutique (référencés par l'identifiant de leur
 * profil). Objet-valeur décrit dans le code (pas en base). Le bureau du CEO n'y figure jamais : il
 * existe dans toute entreprise (#87).
 */
export interface TemplateOffice {
  /** Clé stable du bureau dans le modèle (associe un projet à un bureau lors de l'application). */
  readonly key: string;
  readonly name: string;
  readonly ambiance: Ambiance;
  /** Profils de la boutique embauchés dans ce bureau (`RecruitmentProfile.id`). */
  readonly profileIds: readonly string[];
}

export interface CompanyTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly icon: string;
  readonly offices: readonly TemplateOffice[];
  /** Workflow par défaut du modèle : préparé pour les workflows (#16), jamais renseigné pour l'instant. */
  readonly defaultWorkflowId: null;
}

/** Identifiant du modèle « Entreprise vide », le seul autorisé sans bureau. */
export const EMPTY_TEMPLATE_ID = "empty";
/** Au plus autant d'agents qu'un bureau a de places (6 au maximum). */
export const MAX_TEMPLATE_AGENTS_PER_OFFICE = 6;

/** Places du bureau créé : de quoi accueillir ses agents, au moins 4 (bureau « moyen »), au plus 6. */
export function templateSeats(agents: number): number {
  return Math.min(MAX_TEMPLATE_AGENTS_PER_OFFICE, Math.max(4, agents));
}

/**
 * Invariants d'un modèle : au moins un bureau (sauf l'entreprise vide), des clés de bureau uniques,
 * chaque bureau avec 1 à 6 agents, et chaque profil présent dans la boutique.
 */
export function checkCompanyTemplate(
  template: CompanyTemplate,
  profileExists: (profileId: string) => boolean,
): Result<CompanyTemplate, string> {
  if (template.offices.length === 0 && template.id !== EMPTY_TEMPLATE_ID) {
    return err(`Le modèle « ${template.name} » n'a aucun bureau.`);
  }
  const keys = new Set<string>();
  for (const office of template.offices) {
    if (keys.has(office.key)) return err(`Le bureau « ${office.key} » apparaît deux fois.`);
    keys.add(office.key);
    if (office.profileIds.length === 0) return err(`Le bureau « ${office.name} » n'a aucun agent.`);
    if (office.profileIds.length > MAX_TEMPLATE_AGENTS_PER_OFFICE) {
      return err(`Le bureau « ${office.name} » a trop d'agents.`);
    }
    const unknown = office.profileIds.find((profileId) => !profileExists(profileId));
    if (unknown !== undefined)
      return err(`Le profil « ${unknown} » n'existe pas dans la boutique.`);
  }
  return ok(template);
}

const template = (fields: Omit<CompanyTemplate, "defaultWorkflowId">): CompanyTemplate => ({
  ...fields,
  defaultWorkflowId: null,
});

/** Catalogue des modèles (#83) : chaque rôle est un agent de la boutique (thèmes tech, product, contenu). */
export const COMPANY_TEMPLATES: readonly CompanyTemplate[] = [
  template({
    id: "frontend",
    name: "Développeur front",
    description: "Interfaces, design et tests.",
    icon: "🎨",
    offices: [
      {
        key: "front",
        name: "Studio Front",
        ambiance: "light_wood",
        profileIds: ["frontend-lead", "ux-ui-designer", "qa-tester"],
      },
    ],
  }),
  template({
    id: "backend",
    name: "Développeur back",
    description: "API, bases de données, sécurité.",
    icon: "🛠️",
    offices: [
      {
        key: "api",
        name: "Atelier API",
        ambiance: "carpet",
        profileIds: ["backend-lead", "software-architect", "security-reviewer"],
      },
    ],
  }),
  template({
    id: "fullstack",
    name: "Développeur full stack",
    description: "Du front au back, relu et testé.",
    icon: "🧩",
    offices: [
      {
        key: "web",
        name: "Studio Web",
        ambiance: "light_wood",
        profileIds: ["frontend-developer", "qa-tester"],
      },
      {
        key: "api",
        name: "Atelier API",
        ambiance: "carpet",
        profileIds: ["backend-developer", "reviewer"],
      },
    ],
  }),
  template({
    id: "saas",
    name: "Créateur de SaaS",
    description: "Produit, développement et croissance.",
    icon: "🚀",
    offices: [
      {
        key: "product",
        name: "Produit",
        ambiance: "garden",
        profileIds: ["head-of-product", "product-manager"],
      },
      {
        key: "web",
        name: "Studio Web",
        ambiance: "light_wood",
        profileIds: ["frontend-developer", "backend-developer"],
      },
      {
        key: "growth",
        name: "Croissance",
        ambiance: "gaming",
        profileIds: ["community-manager"],
      },
    ],
  }),
  template({
    id: "content",
    name: "Créateur de contenu",
    description: "Vidéos longues et courtes, réseaux sociaux.",
    icon: "✍️",
    offices: [
      {
        key: "writing",
        name: "Rédaction",
        ambiance: "garden",
        profileIds: ["youtube-scriptwriter", "short-form-scriptwriter"],
      },
      {
        key: "social",
        name: "Réseaux sociaux",
        ambiance: "gaming",
        profileIds: ["community-manager", "trend-scout"],
      },
    ],
  }),
  template({
    id: "data",
    name: "Data et IA",
    description: "Données, modèles et analyses fiables.",
    icon: "📊",
    offices: [
      {
        key: "lab",
        name: "Labo Data",
        ambiance: "carpet",
        profileIds: ["database-expert", "backend-developer", "reviewer"],
      },
    ],
  }),
  template({
    id: EMPTY_TEMPLATE_ID,
    name: "Entreprise vide",
    description: "Je construis tout moi-même.",
    icon: "＋",
    offices: [],
  }),
];

export function findCompanyTemplate(id: string): CompanyTemplate | undefined {
  return COMPANY_TEMPLATES.find((candidate) => candidate.id === id);
}
