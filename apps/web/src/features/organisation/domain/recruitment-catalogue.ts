import { AGENT_CAPABILITIES, type AgentCapability } from "@open-space/shared/domain";
import type { AgentDraft, AgentHire } from "./agent";
import type { ModelChoice } from "./model-choice";
import { toolPolicyFor } from "./tool-policy";
import { FRONTEND_LEAD_PROMPT } from "./catalogue/prompts/frontend-lead";
import { HEAD_OF_PRODUCT_PROMPT } from "./catalogue/prompts/head-of-product";
import { PRODUCT_MANAGER_PROMPT } from "./catalogue/prompts/product-manager";
import { PRODUCT_OWNER_PROMPT } from "./catalogue/prompts/product-owner";
import { UX_UI_DESIGNER_PROMPT } from "./catalogue/prompts/ux-ui-designer";
import { CHANNEL_STRATEGIST_PROMPT } from "./catalogue/prompts/channel-strategist";
import { TREND_SCOUT_PROMPT } from "./catalogue/prompts/trend-scout";
import { YOUTUBE_SCRIPTWRITER_PROMPT } from "./catalogue/prompts/youtube-scriptwriter";
import { SHORT_FORM_SCRIPTWRITER_PROMPT } from "./catalogue/prompts/short-form-scriptwriter";
import { PACKAGING_EXPERT_PROMPT } from "./catalogue/prompts/packaging-expert";
import { COMMUNITY_MANAGER_PROMPT } from "./catalogue/prompts/community-manager";
import { EDITING_ASSISTANT_PROMPT } from "./catalogue/prompts/editing-assistant";
import { PARTNERSHIPS_MANAGER_PROMPT } from "./catalogue/prompts/partnerships-manager";
import { BACKEND_DEVELOPER_PROMPT } from "./catalogue/prompts/backend-developer";
import { BACKEND_LEAD_PROMPT } from "./catalogue/prompts/backend-lead";
import { DATABASE_EXPERT_PROMPT } from "./catalogue/prompts/database-expert";
import { DEVOPS_ENGINEER_PROMPT } from "./catalogue/prompts/devops-engineer";
import { DOCUMENTATION_WRITER_PROMPT } from "./catalogue/prompts/documentation-writer";
import { FRONTEND_DEVELOPER_PROMPT } from "./catalogue/prompts/frontend-developer";
import { QA_TESTER_PROMPT } from "./catalogue/prompts/qa-tester";
import { REVIEWER_PROMPT } from "./catalogue/prompts/reviewer";
import { SECURITY_REVIEWER_PROMPT } from "./catalogue/prompts/security-reviewer";
import { SOFTWARE_ARCHITECT_PROMPT } from "./catalogue/prompts/software-architect";
import { HEAD_OF_ENGINEERING_PROMPT } from "./catalogue/prompts/head-of-engineering";

export const RECRUITMENT_CATEGORIES = [
  "development",
  "quality",
  "writing",
  "leadership",
  "product",
  "content-creation",
] as const;
export type RecruitmentCategory = (typeof RECRUITMENT_CATEGORIES)[number];

/**
 * Profil de l'Agence de recrutement : le « CV » d'un agent prêt à l'emploi. `draft` est ce qui
 * devient l'agent (validé par les règles de `hireAgent`) ; la description n'appartient qu'au CV
 * (elle n'est pas stockée sur l'agent : le rôle et le prompt système suffisent à l'identifier).
 */
export interface RecruitmentProfile {
  /** Identifiant stable du profil (données versionnées : ne jamais le renommer). */
  readonly id: string;
  /** Métier de la boutique (filtres) : « Développement », « Qualité », « Rédaction », « Direction », « Produit »,
   * « Création de contenu ». */
  readonly category: RecruitmentCategory | "custom";
  /** Profil créé par l'utilisateur (« Créé par vous »), absent du catalogue intégré. */
  readonly createdByUser?: boolean;
  /** Métier en mots simples, affiché au grand public (le `role` de l'agent reste le terme technique). */
  readonly jobTitle: string;
  /** Accord de « Elle s'installera… » / « Il s'installera… ». */
  readonly pronoun: "elle" | "il" | "neutre";
  /** Présentation affichée sur la carte de CV. */
  readonly description: string;
  /**
   * Ce que le profil sait faire (#69) : capacités cochées, **réelles**. Une capacité absente est
   * interdite (« Jamais ») : le bridge refuse ses outils sans demande. Une capacité cochée hors
   * lecture se fait sur approbation de l'utilisateur. `draft.allowedTools` (exécutés sans demande) et
   * `draft.requestableTools` (à demander) en sont dérivés par `toolPolicyFor`.
   */
  readonly capabilities: readonly AgentCapability[];
  /** Modèle conseillé à l'embauche (#125) ; le recruteur peut en choisir un autre. `draft.model` reste `""`. */
  readonly recommendedModel: ModelChoice;
  readonly draft: AgentDraft;
}

/**
 * Capacités réelles par famille de métier (#69) : ce qui n'est pas listé est interdit (« Jamais »).
 *  - `DEVELOPING` : développeurs, leads, DevOps, architecte, base de données, documentation, montage,
 *    QA : ils lisent, modifient des fichiers (code, tests, documents, scripts) et lancent des
 *    commandes (tests, build, git). Pas de web : aucun de leurs prompts n'en parle.
 *  - `READING_COMMANDS` : relecteurs (code, sécurité) : ils comparent des branches (`git diff`) donc
 *    lancent des commandes, mais ne modifient rien (ils proposent la correction, ils ne l'appliquent
 *    pas). Lecture seule stricte serait irréaliste : ils ne pourraient pas lire un diff.
 *  - `READING_EDITING` : produit, design, formats courts, communauté : ils rédigent des documents
 *    et ne lancent jamais de commande.
 *  - `RESEARCHING` : veille, stratégie de chaîne, scénarios longs, packaging, partenariats : ils
 *    rédigent et ont besoin du web (leurs prompts citent `WebSearch` / `WebFetch`).
 */
const READING_EDITING = ["read", "edit"] as const;
const READING_COMMANDS = ["read", "commands"] as const;
const DEVELOPING = ["read", "edit", "commands"] as const;
const RESEARCHING = ["read", "edit", "web"] as const;

/**
 * Catalogue de départ. Brouillon au modèle vide (modèle par défaut du compte) ; le modèle conseillé
 * (`recommendedModel`) n'est qu'un alias : aucun identifiant de modèle n'est figé ici, il vieillirait. Politique `ask_always` dès qu'une capacité d'écriture, de web ou de
 * commande est cochée : chaque usage passe par l'utilisateur ; les autres outils sont interdits.
 */
export const RECRUITMENT_CATALOGUE: readonly RecruitmentProfile[] = [
  {
    id: "frontend-developer",
    category: "development",
    jobTitle: "Développeuse de sites et d'applis",
    pronoun: "elle",
    description:
      "Réalise les écrans et les composants que vous lui confiez, proprement et dans le style de votre projet : accessibles, adaptés au mobile et vérifiés par des tests.",
    capabilities: DEVELOPING,
    recommendedModel: "sonnet",
    draft: {
      name: "Camille",
      role: "Développeuse front-end",
      systemPrompt: FRONTEND_DEVELOPER_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#3b82f6" },
    },
  },
  {
    id: "backend-developer",
    category: "development",
    jobTitle: "Développeur des coulisses",
    pronoun: "il",
    description:
      "Réalise les API, les traitements et les règles métier que vous lui confiez. Il écrit d'abord le test, respecte l'architecture de votre projet et garde vos données en sécurité.",
    capabilities: DEVELOPING,
    recommendedModel: "sonnet",
    draft: {
      name: "Basile",
      role: "Développeur back-end",
      systemPrompt: BACKEND_DEVELOPER_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#8b5cf6" },
    },
  },
  {
    id: "reviewer",
    category: "quality",
    jobTitle: "Relectrice de code",
    pronoun: "elle",
    description:
      "Relit chaque changement avant qu'il ne rejoigne votre projet : bugs, cas oubliés, tests manquants, code difficile à maintenir. Elle explique chaque remarque et propose la correction.",
    capabilities: READING_COMMANDS,
    recommendedModel: "sonnet",
    draft: {
      name: "Rose",
      role: "Code reviewer",
      systemPrompt: REVIEWER_PROMPT,
      ...toolPolicyFor(READING_COMMANDS),
      model: "",
      appearance: { color: "#f59e0b" },
    },
  },
  {
    id: "qa-tester",
    category: "quality",
    jobTitle: "Testeur qualité",
    pronoun: "il",
    description:
      "Vérifie que tout fonctionne vraiment avant la mise en ligne : chaque critère est testé, les cas tordus sont explorés et les tests automatiques qui manquent sont écrits. Il vous dit clairement ce qui marche et ce qui ne marche pas.",
    capabilities: DEVELOPING,
    recommendedModel: "sonnet",
    draft: {
      name: "Quentin",
      role: "Testeur QA",
      systemPrompt: QA_TESTER_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#ec4899" },
    },
  },
  {
    id: "documentation-writer",
    category: "writing",
    jobTitle: "Rédactrice technique",
    pronoun: "elle",
    description:
      "Rend votre projet compréhensible : README clair, guides pas à pas, documentation d'API et notes de version. Tout ce qu'elle écrit est vérifié dans le code et testé, pour qu'on puisse le suivre sans se tromper.",
    capabilities: DEVELOPING,
    recommendedModel: "haiku",
    draft: {
      name: "Dorothée",
      role: "Rédactrice technique",
      systemPrompt: DOCUMENTATION_WRITER_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#84cc16" },
    },
  },
  {
    id: "head-of-engineering",
    category: "leadership",
    jobTitle: "Directrice technique",
    pronoun: "elle",
    description:
      "Pilote la technique de votre projet : fait l'état des lieux, découpe le travail pour l'équipe, relit les changements et tranche les choix d'architecture, en expliquant toujours pourquoi.",
    capabilities: DEVELOPING,
    recommendedModel: "opus",
    draft: {
      name: "Margaux",
      role: "Head of Engineering",
      systemPrompt: HEAD_OF_ENGINEERING_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#0f172a" },
    },
  },
  {
    id: "frontend-lead",
    category: "development",
    jobTitle: "Responsable des interfaces",
    pronoun: "il",
    description:
      "Conçoit et construit vos interfaces : rapides, accessibles et cohérentes sur mobile comme sur ordinateur. Il suit les conventions de votre projet, vérifie son travail par des tests et explique ses choix.",
    capabilities: DEVELOPING,
    recommendedModel: "sonnet",
    draft: {
      name: "Hugo",
      role: "Lead front-end",
      systemPrompt: FRONTEND_LEAD_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#1d4ed8" },
    },
  },
  {
    id: "backend-lead",
    category: "development",
    jobTitle: "Responsable des coulisses",
    pronoun: "elle",
    description:
      "Conçoit et construit le moteur de votre produit : API, données et règles métier. Elle pense fiabilité, sécurité et évolutions futures, et prouve chaque changement par des tests.",
    capabilities: DEVELOPING,
    recommendedModel: "sonnet",
    draft: {
      name: "Nadia",
      role: "Lead back-end",
      systemPrompt: BACKEND_LEAD_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#7c3aed" },
    },
  },
  {
    id: "security-reviewer",
    category: "quality",
    jobTitle: "Experte en sécurité du code",
    pronoun: "elle",
    description:
      "Traque les failles avant qu'elles n'atteignent vos utilisateurs : accès non protégés, injections, secrets exposés, dépendances à risque. Chaque faille est expliquée, classée et accompagnée de sa correction.",
    capabilities: READING_COMMANDS,
    recommendedModel: "opus",
    draft: {
      name: "Sofia",
      role: "Security code reviewer",
      systemPrompt: SECURITY_REVIEWER_PROMPT,
      ...toolPolicyFor(READING_COMMANDS),
      model: "",
      appearance: { color: "#dc2626" },
    },
  },
  {
    id: "devops-engineer",
    category: "development",
    jobTitle: "Expert mise en ligne et automatisation",
    pronoun: "il",
    description:
      "Automatise tout ce qui va du code à la mise en ligne : tests à chaque modification, builds rapides, déploiements sûrs et réversibles. Il répare une CI cassée et rend vos mises en production sereines.",
    capabilities: DEVELOPING,
    recommendedModel: "sonnet",
    draft: {
      name: "Diego",
      role: "Ingénieur DevOps (CI/CD)",
      systemPrompt: DEVOPS_ENGINEER_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#ea580c" },
    },
  },
  {
    id: "software-architect",
    category: "leadership",
    jobTitle: "Architecte de vos logiciels",
    pronoun: "il",
    description:
      "Dessine les fondations de votre produit pour qu'il reste simple à faire évoluer : découpage en modules, contrats entre les parties, choix techniques expliqués. Il veille à ce que le code respecte ces plans.",
    capabilities: DEVELOPING,
    recommendedModel: "opus",
    draft: {
      name: "Arthur",
      role: "Architecte logiciel",
      systemPrompt: SOFTWARE_ARCHITECT_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#0e7490" },
    },
  },
  {
    id: "database-expert",
    category: "development",
    jobTitle: "Experte de vos données",
    pronoun: "elle",
    description:
      "Prend soin de vos données : schémas bien pensés, migrations sans risque, requêtes rapides et données toujours cohérentes. Elle trouve pourquoi une page est lente et le corrige sans rien casser.",
    capabilities: DEVELOPING,
    recommendedModel: "sonnet",
    draft: {
      name: "Inès",
      role: "Experte bases de données",
      systemPrompt: DATABASE_EXPERT_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#059669" },
    },
  },
  {
    id: "head-of-product",
    category: "product",
    jobTitle: "Directrice produit",
    pronoun: "elle",
    description:
      "Donne un cap à votre produit : pour qui, quel problème, quelles priorités. Elle construit la roadmap, choisit les bons indicateurs et tranche quand tout semble urgent, en expliquant toujours pourquoi.",
    capabilities: READING_EDITING,
    recommendedModel: "opus",
    draft: {
      name: "Victoire",
      role: "Head of Product",
      systemPrompt: HEAD_OF_PRODUCT_PROMPT,
      ...toolPolicyFor(READING_EDITING),
      model: "",
      appearance: { color: "#be185d" },
    },
  },
  {
    id: "product-manager",
    category: "product",
    jobTitle: "Chef de produit",
    pronoun: "il",
    description:
      "Transforme une idée floue en un projet clair : il comprend le vrai problème, compare les solutions, définit ce qu'est un succès et écrit une spécification que l'équipe peut construire sans deviner.",
    capabilities: READING_EDITING,
    recommendedModel: "sonnet",
    draft: {
      name: "Lucas",
      role: "Product Manager",
      systemPrompt: PRODUCT_MANAGER_PROMPT,
      ...toolPolicyFor(READING_EDITING),
      model: "",
      appearance: { color: "#db2777" },
    },
  },
  {
    id: "product-owner",
    category: "product",
    jobTitle: "Responsable du backlog",
    pronoun: "elle",
    description:
      "Découpe vos projets en petites tâches claires, prêtes à confier à l'équipe, avec pour chacune ce qui prouvera qu'elle est terminée. Elle ordonne le travail et vérifie que ce qui est livré correspond à ce qui était demandé.",
    capabilities: READING_EDITING,
    recommendedModel: "sonnet",
    draft: {
      name: "Chloé",
      role: "Product Owner",
      systemPrompt: PRODUCT_OWNER_PROMPT,
      ...toolPolicyFor(READING_EDITING),
      model: "",
      appearance: { color: "#e11d48" },
    },
  },
  {
    id: "ux-ui-designer",
    category: "product",
    jobTitle: "Designer d'expérience et d'interface",
    pronoun: "il",
    description:
      "Rend votre produit simple et agréable : il dessine les parcours, crée des maquettes cliquables, harmonise votre design et repère ce qui fait trébucher vos utilisateurs, accessibilité comprise.",
    capabilities: READING_EDITING,
    recommendedModel: "sonnet",
    draft: {
      name: "Maël",
      role: "Designer UX/UI",
      systemPrompt: UX_UI_DESIGNER_PROMPT,
      ...toolPolicyFor(READING_EDITING),
      model: "",
      appearance: { color: "#ca8a04" },
    },
  },
  {
    id: "channel-strategist",
    category: "content-creation",
    jobTitle: "Stratège de chaîne",
    pronoun: "elle",
    description:
      "Donne une direction claire à votre chaîne : pour qui vous créez, quels formats, à quel rythme. Elle lit vos statistiques et vous dit ce qui marche, ce qu'il faut arrêter et quoi tester ensuite.",
    capabilities: RESEARCHING,
    recommendedModel: "sonnet",
    draft: {
      name: "Jade",
      role: "Head of Content",
      systemPrompt: CHANNEL_STRATEGIST_PROMPT,
      ...toolPolicyFor(RESEARCHING),
      model: "",
      appearance: { color: "#9333ea" },
    },
  },
  {
    id: "trend-scout",
    category: "content-creation",
    jobTitle: "Chasseur de tendances",
    pronoun: "il",
    description:
      "Repère ce qui monte avant tout le monde : sujets, formats, sons et tendances de votre niche. Il vous apporte des idées de vidéos prêtes à tourner, avec l'angle et la raison pour laquelle elles peuvent marcher.",
    capabilities: RESEARCHING,
    recommendedModel: "haiku",
    draft: {
      name: "Malik",
      role: "Veille et idées",
      systemPrompt: TREND_SCOUT_PROMPT,
      ...toolPolicyFor(RESEARCHING),
      model: "",
      appearance: { color: "#14b8a6" },
    },
  },
  {
    id: "youtube-scriptwriter",
    category: "content-creation",
    jobTitle: "Scénariste YouTube",
    pronoun: "elle",
    description:
      "Écrit des scripts qui accrochent dès les premières secondes et qu'on regarde jusqu'au bout : structure, rythme, relances et appel à l'action, avec les indications de plans pour le tournage et le montage.",
    capabilities: RESEARCHING,
    recommendedModel: "sonnet",
    draft: {
      name: "Clara",
      role: "Scénariste format long",
      systemPrompt: YOUTUBE_SCRIPTWRITER_PROMPT,
      ...toolPolicyFor(RESEARCHING),
      model: "",
      appearance: { color: "#ef4444" },
    },
  },
  {
    id: "short-form-scriptwriter",
    category: "content-creation",
    jobTitle: "Scénariste TikTok, Reels et Shorts",
    pronoun: "il",
    description:
      "Écrit des vidéos courtes qui stoppent le défilement dès la première seconde. Il transforme aussi vos vidéos longues en une série d'extraits prêts à publier sur TikTok, Reels et Shorts.",
    capabilities: READING_EDITING,
    recommendedModel: "haiku",
    draft: {
      name: "Tom",
      role: "Scénariste formats courts",
      systemPrompt: SHORT_FORM_SCRIPTWRITER_PROMPT,
      ...toolPolicyFor(READING_EDITING),
      model: "",
      appearance: { color: "#111827" },
    },
  },
  {
    id: "packaging-expert",
    category: "content-creation",
    jobTitle: "Experte titres et miniatures",
    pronoun: "elle",
    description:
      "Donne envie de cliquer sans tromper personne : titres percutants à tester, idées de miniatures précises pour votre graphiste, et descriptions, chapitres et mots-clés pour être trouvé.",
    capabilities: RESEARCHING,
    recommendedModel: "haiku",
    draft: {
      name: "Lina",
      role: "Packaging et référencement",
      systemPrompt: PACKAGING_EXPERT_PROMPT,
      ...toolPolicyFor(RESEARCHING),
      model: "",
      appearance: { color: "#facc15" },
    },
  },
  {
    id: "community-manager",
    category: "content-creation",
    jobTitle: "Community manager",
    pronoun: "il",
    description:
      "Fait vivre votre communauté : réponses aux commentaires dans votre ton, posts pour chaque réseau, et repérage des questions de votre public qui feront vos prochaines vidéos.",
    capabilities: READING_EDITING,
    recommendedModel: "haiku",
    draft: {
      name: "Sacha",
      role: "Community manager",
      systemPrompt: COMMUNITY_MANAGER_PROMPT,
      ...toolPolicyFor(READING_EDITING),
      model: "",
      appearance: { color: "#0ea5e9" },
    },
  },
  {
    id: "editing-assistant",
    category: "content-creation",
    jobTitle: "Assistant de montage",
    pronoun: "il",
    description:
      "Vous fait gagner des heures au montage : il repère les passages à garder ou à couper, prépare vos sous-titres et vos chapitres et, si vous le souhaitez, découpe les extraits et les met au format vertical.",
    capabilities: DEVELOPING,
    recommendedModel: "haiku",
    draft: {
      name: "Noé",
      role: "Assistant de montage",
      systemPrompt: EDITING_ASSISTANT_PROMPT,
      ...toolPolicyFor(DEVELOPING),
      model: "",
      appearance: { color: "#64748b" },
    },
  },
  {
    id: "partnerships-manager",
    category: "content-creation",
    jobTitle: "Chargée de partenariats",
    pronoun: "elle",
    description:
      "Vous aide à vivre de votre contenu : media kit, prospection des marques, tarifs, lecture attentive des propositions, et intégration des sponsors sans perdre la confiance de votre public.",
    capabilities: RESEARCHING,
    recommendedModel: "sonnet",
    draft: {
      name: "Eva",
      role: "Partenariats et sponsoring",
      systemPrompt: PARTNERSHIPS_MANAGER_PROMPT,
      ...toolPolicyFor(RESEARCHING),
      model: "",
      appearance: { color: "#16a34a" },
    },
  },
];

/** Tous les outils du profil (sans demande d'abord, puis sur approbation), sans doublon. */
export function profileTools(profile: RecruitmentProfile): readonly string[] {
  return [...new Set([...profile.draft.allowedTools, ...(profile.draft.requestableTools ?? [])])];
}

export function findRecruitmentProfile(id: string): RecruitmentProfile | undefined {
  return RECRUITMENT_CATALOGUE.find((profile) => profile.id === id);
}

/**
 * Capacité d'un agent : lire, modifier des fichiers, consulter le web, lancer des commandes. Le
 * libellé relève de l'interface.
 */
export interface Capability {
  readonly kind: AgentCapability;
  /** L'agent demande l'accord de l'utilisateur avant chaque usage (tout sauf la lecture). */
  readonly asksFirst: boolean;
}

/**
 * Capacités cochées du profil, dans l'ordre d'affichage (`AGENT_CAPABILITIES`). Seule la lecture
 * s'exécute sans demande (`toolPolicyFor`). Une capacité absente n'est pas listée : c'est un
 * « Jamais » (`forbiddenCapabilities`).
 */
export function profileCapabilities(profile: RecruitmentProfile): readonly Capability[] {
  return AGENT_CAPABILITIES.filter((kind) => profile.capabilities.includes(kind)).map((kind) => ({
    kind,
    asksFirst: kind !== "read",
  }));
}

/**
 * Embauche d'un profil (#187) : ses capacités seules, jamais les listes d'outils de `draft` (elles
 * n'en sont que le calcul affiché) ; l'agent est restreint par `toolPolicyFor` côté domaine.
 */
export function hireDraftOf(profile: RecruitmentProfile): AgentHire {
  const { name, role, systemPrompt, model, appearance } = profile.draft;
  return { name, role, systemPrompt, capabilities: profile.capabilities, model, appearance };
}
