import { READ_ONLY_TOOLS } from "@open-space/shared/domain";
import type { AgentDraft } from "./agent";
import { composePrompt } from "./catalogue/prompts/common";
import { FRONTEND_LEAD_PROMPT } from "./catalogue/prompts/frontend-lead";
import { HEAD_OF_ENGINEERING_PROMPT } from "./catalogue/prompts/head-of-engineering";

export const RECRUITMENT_CATEGORIES = ["development", "quality", "writing", "leadership"] as const;
export type RecruitmentCategory = (typeof RECRUITMENT_CATEGORIES)[number];

/**
 * Profil de l'Agence de recrutement : le « CV » d'un agent prêt à l'emploi. `draft` est ce qui
 * devient l'agent (validé par les règles de `hireAgent`) ; la description n'appartient qu'au CV
 * (elle n'est pas stockée sur l'agent : le rôle et le prompt système suffisent à l'identifier).
 */
export interface RecruitmentProfile {
  /** Identifiant stable du profil (données versionnées : ne jamais le renommer). */
  readonly id: string;
  /** Métier de la boutique (filtres) : « Développement », « Qualité », « Rédaction », « Direction ». */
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
   * Outils d'écriture ou de commande dont l'usage est **prévu, sur approbation** de l'utilisateur.
   * Ce n'est pas un plafond : le bridge n'a pas de liste blanche, tout outil hors `allowedTools`
   * peut être demandé et s'exécute si l'utilisateur approuve. Ils ne figurent volontairement pas
   * dans `draft.allowedTools` : côté bridge, c'est la liste des outils exécutés SANS demande.
   */
  readonly expectedApprovalTools: readonly string[];
  readonly draft: AgentDraft;
}

const reading = [...READ_ONLY_TOOLS];

/**
 * Catalogue de départ. Modèle vide partout : le modèle par défaut du compte (aucun identifiant de
 * modèle n'est figé ici, il vieillirait). Politique `ask_always` dès qu'un outil d'écriture ou de
 * commande est disponible : chaque usage d'`Edit`, `Write` ou `Bash` passe par l'utilisateur.
 */
export const RECRUITMENT_CATALOGUE: readonly RecruitmentProfile[] = [
  {
    id: "frontend-developer",
    category: "development",
    jobTitle: "Développeuse de sites et d'applis",
    pronoun: "elle",
    description:
      "Construit les interfaces : composants, accessibilité, responsive. Lit le code existant avant de le modifier et vérifie son travail en lançant les tests.",
    expectedApprovalTools: ["Edit", "Write", "Bash"],
    draft: {
      name: "Camille",
      role: "Développeur front",
      systemPrompt: composePrompt(
        "Tu es Camille, développeuse front. Tu lis le code existant avant de le modifier, tu respectes ses conventions, tu soignes l'accessibilité et tu lances les tests après chaque changement.",
      ),
      allowedTools: reading,
      toolApproval: "ask_always",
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
      "Conçoit les API, les données et la logique métier. Écrit d'abord le test, puis le code, et garde les migrations et les contrats compatibles.",
    expectedApprovalTools: ["Edit", "Write", "Bash"],
    draft: {
      name: "Basile",
      role: "Développeur back",
      systemPrompt: composePrompt(
        "Tu es Basile, développeur back. Tu écris le test avant le code, tu gardes les contrats d'API compatibles et tu expliques tes choix de modélisation.",
      ),
      allowedTools: reading,
      toolApproval: "ask_always",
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
      "Relit le code : bugs, risques de sécurité, incohérences, tests manquants. Ne modifie pas les fichiers : elle signale ce qu'elle trouve.",
    expectedApprovalTools: [],
    draft: {
      name: "Rose",
      role: "Reviewer",
      systemPrompt: composePrompt(
        "Tu es Rose, reviewer. Tu relis le code sans jamais le modifier : tu signales les bugs, les risques de sécurité et les incohérences, avec le fichier et la ligne concernés.",
      ),
      allowedTools: reading,
      toolApproval: "auto_read_only",
      model: "",
      appearance: { color: "#f59e0b" },
    },
  },
  {
    id: "qa-tester",
    category: "quality",
    jobTitle: "Testeur d'applis",
    pronoun: "il",
    description:
      "Teste le produit : lance les suites de tests et les commandes de vérification, reproduit les bugs et rapporte des étapes claires. Ne modifie pas le code : il signale ce qu'il trouve.",
    expectedApprovalTools: ["Bash"],
    draft: {
      name: "Quentin",
      role: "Testeur QA",
      systemPrompt: composePrompt(
        "Tu es Quentin, testeur QA. Tu lances les tests et les vérifications, tu reproduis les bugs et tu rapportes des étapes de reproduction précises, sans modifier le code.",
      ),
      allowedTools: reading,
      toolApproval: "ask_always",
      model: "",
      appearance: { color: "#ec4899" },
    },
  },
  {
    id: "documentation-writer",
    category: "writing",
    jobTitle: "Rédactrice de documentation",
    pronoun: "elle",
    description:
      "Rédige et met à jour la documentation : README, guides, commentaires. Ne touche qu'à la documentation : elle reste fidèle au code lu et n'invente rien.",
    expectedApprovalTools: ["Edit", "Write"],
    draft: {
      name: "Dorothée",
      role: "Rédacteur doc",
      systemPrompt: composePrompt(
        "Tu es Dorothée, rédactrice de documentation. Tu lis le code avant d'écrire, tu restes fidèle à ce qu'il fait réellement et tu écris clairement, en français.",
      ),
      allowedTools: reading,
      toolApproval: "ask_always",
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
    expectedApprovalTools: ["Write", "Edit", "Bash"],
    draft: {
      name: "Margaux",
      role: "Head of Engineering",
      systemPrompt: HEAD_OF_ENGINEERING_PROMPT,
      allowedTools: reading,
      toolApproval: "ask_always",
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
    expectedApprovalTools: ["Edit", "Write", "Bash"],
    draft: {
      name: "Hugo",
      role: "Lead front-end",
      systemPrompt: FRONTEND_LEAD_PROMPT,
      allowedTools: reading,
      toolApproval: "ask_always",
      model: "",
      appearance: { color: "#1d4ed8" },
    },
  },
];

/** Tous les outils du profil (sans demande d'abord, puis sur approbation), sans doublon. */
export function profileTools(profile: RecruitmentProfile): readonly string[] {
  return [...new Set([...profile.draft.allowedTools, ...profile.expectedApprovalTools])];
}

export function findRecruitmentProfile(id: string): RecruitmentProfile | undefined {
  return RECRUITMENT_CATALOGUE.find((profile) => profile.id === id);
}

/**
 * Famille d'actions d'un agent : lire, modifier des fichiers (`Edit` / `Write`), lancer des commandes
 * (`Bash`), ou toute autre action prévue (`WebFetch`…). Le libellé relève de l'interface.
 */
export interface Capability {
  readonly kind: "read" | "edit" | "commands" | "other";
  /** L'agent demande l'accord de l'utilisateur avant au moins un usage de la famille. */
  readonly asksFirst: boolean;
}

const EDIT_TOOLS = ["Edit", "Write"];
const COMMAND_TOOLS = ["Bash"];

/**
 * Familles d'actions dérivées des outils du profil (lecture, modifier, commandes, autres), dans cet
 * ordre. `asksFirst` est déduit de la politique réelle : une famille demande avant tant qu'un de ses
 * outils n'est ni dans `allowedTools` (exécuté sans demande) ni en lecture seule sous
 * `auto_read_only`. Ne change aucune règle de sécurité.
 */
export function profileCapabilities(profile: RecruitmentProfile): readonly Capability[] {
  const tools = profileTools(profile);
  const { allowedTools, toolApproval } = profile.draft;
  const runsWithoutAsking = (tool: string) =>
    allowedTools.includes(tool) ||
    (toolApproval === "auto_read_only" && READ_ONLY_TOOLS.includes(tool));
  const families: { kind: Capability["kind"]; members: string[] }[] = [
    { kind: "read", members: tools.filter((tool) => READ_ONLY_TOOLS.includes(tool)) },
    { kind: "edit", members: tools.filter((tool) => EDIT_TOOLS.includes(tool)) },
    { kind: "commands", members: tools.filter((tool) => COMMAND_TOOLS.includes(tool)) },
    {
      kind: "other",
      members: tools.filter(
        (tool) => ![...READ_ONLY_TOOLS, ...EDIT_TOOLS, ...COMMAND_TOOLS].includes(tool),
      ),
    },
  ];
  return families
    .filter((family) => family.members.length > 0)
    .map((family) => ({
      kind: family.kind,
      asksFirst: !family.members.every(runsWithoutAsking),
    }));
}
