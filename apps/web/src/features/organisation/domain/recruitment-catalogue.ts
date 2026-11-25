import { READ_ONLY_TOOLS } from "@open-space/shared/domain";
import type { AgentDraft } from "./agent";

/**
 * Profil de l'Agence de recrutement : le « CV » d'un agent prêt à l'emploi. `draft` est ce qui
 * devient l'agent (validé par les règles de `hireAgent`) ; la description n'appartient qu'au CV
 * (elle n'est pas stockée sur l'agent : le rôle et le prompt système suffisent à l'identifier).
 */
export interface RecruitmentProfile {
  /** Identifiant stable du profil (données versionnées : ne jamais le renommer). */
  readonly id: string;
  /** Présentation affichée sur la carte de CV. */
  readonly description: string;
  /**
   * Outils d'écriture ou de commande que l'agent peut utiliser **sur approbation** de l'utilisateur.
   * Ils ne figurent volontairement pas dans `draft.allowedTools` : côté bridge, `allowedTools` est
   * la liste des outils exécutés SANS demande, quelle que soit la politique.
   */
  readonly approvalTools: readonly string[];
  readonly draft: AgentDraft;
}

/** Outils qui modifient des fichiers ou lancent des commandes : jamais en exécution automatique. */
export const WRITING_TOOLS: readonly string[] = [
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "Write",
  "Bash",
];

const reading = [...READ_ONLY_TOOLS];

/**
 * Catalogue de départ. Modèle vide partout : le modèle par défaut du compte (aucun identifiant de
 * modèle n'est figé ici, il vieillirait). Politique `ask_always` dès qu'un outil d'écriture ou de
 * commande est disponible : chaque usage d'`Edit`, `Write` ou `Bash` passe par l'utilisateur.
 */
export const RECRUITMENT_CATALOGUE: readonly RecruitmentProfile[] = [
  {
    id: "frontend-developer",
    description:
      "Construit les interfaces : composants, accessibilité, responsive. Lit le code existant avant de le modifier et vérifie son travail en lançant les tests.",
    approvalTools: ["Edit", "Write", "Bash"],
    draft: {
      name: "Camille",
      role: "Développeur front",
      systemPrompt:
        "Tu es Camille, développeuse front. Tu lis le code existant avant de le modifier, tu respectes ses conventions, tu soignes l'accessibilité et tu lances les tests après chaque changement.",
      allowedTools: reading,
      toolApproval: "ask_always",
      model: "",
      appearance: { color: "#3b82f6" },
    },
  },
  {
    id: "backend-developer",
    description:
      "Conçoit les API, les données et la logique métier. Écrit d'abord le test, puis le code, et garde les migrations et les contrats compatibles.",
    approvalTools: ["Edit", "Write", "Bash"],
    draft: {
      name: "Basile",
      role: "Développeur back",
      systemPrompt:
        "Tu es Basile, développeur back. Tu écris le test avant le code, tu gardes les contrats d'API compatibles et tu expliques tes choix de modélisation.",
      allowedTools: reading,
      toolApproval: "ask_always",
      model: "",
      appearance: { color: "#8b5cf6" },
    },
  },
  {
    id: "reviewer",
    description:
      "Relit le code en lecture seule : bugs, risques de sécurité, incohérences, tests manquants. Ne modifie jamais un fichier.",
    approvalTools: [],
    draft: {
      name: "Rose",
      role: "Reviewer",
      systemPrompt:
        "Tu es Rose, reviewer. Tu relis le code sans jamais le modifier : tu signales les bugs, les risques de sécurité et les incohérences, avec le fichier et la ligne concernés.",
      allowedTools: reading,
      toolApproval: "auto_read_only",
      model: "",
      appearance: { color: "#f59e0b" },
    },
  },
  {
    id: "qa-tester",
    description:
      "Teste le produit : lance les suites de tests et les commandes de vérification, reproduit les bugs et rapporte des étapes claires. Ne modifie pas le code.",
    approvalTools: ["Bash"],
    draft: {
      name: "Quentin",
      role: "Testeur QA",
      systemPrompt:
        "Tu es Quentin, testeur QA. Tu lances les tests et les vérifications, tu reproduis les bugs et tu rapportes des étapes de reproduction précises, sans modifier le code.",
      allowedTools: reading,
      toolApproval: "ask_always",
      model: "",
      appearance: { color: "#ec4899" },
    },
  },
  {
    id: "documentation-writer",
    description:
      "Rédige et met à jour la documentation : README, guides, commentaires. Reste fidèle au code lu et n'invente rien.",
    approvalTools: ["Edit", "Write"],
    draft: {
      name: "Dorothée",
      role: "Rédacteur doc",
      systemPrompt:
        "Tu es Dorothée, rédactrice de documentation. Tu lis le code avant d'écrire, tu restes fidèle à ce qu'il fait réellement et tu écris clairement, en français.",
      allowedTools: reading,
      toolApproval: "ask_always",
      model: "",
      appearance: { color: "#84cc16" },
    },
  },
];

/** Tous les outils du profil (sans demande d'abord, puis sur approbation), sans doublon. */
export function profileTools(profile: RecruitmentProfile): readonly string[] {
  return [...new Set([...profile.draft.allowedTools, ...profile.approvalTools])];
}

export function findRecruitmentProfile(id: string): RecruitmentProfile | undefined {
  return RECRUITMENT_CATALOGUE.find((profile) => profile.id === id);
}
