import type { AgentCapability } from "@open-space/shared/domain";
import { AGENT_COLORS } from "../domain/agent-palette";
import { customProfileToRecruitment, type CustomProfileDraft } from "../domain/custom-profile";
import type { ModelAvailability, ModelChoice } from "../domain/model-choice";
import type { OrganisationApiFailure } from "../application/organisation-api";
import { CAPABILITY_LABELS } from "./capability-labels";
import { effectiveModelChoice } from "./model-choice-view";
import { shopCards, type ShopCard } from "./shop-view";

// Modèle de vue du formulaire « Créer un agent » : libellés en mots simples (jamais « tools ») et état du formulaire, purs. Les règles (bornes, capacités, modèle) sont celles du
// domaine : le formulaire ne les redit pas.

/** Saisie du formulaire. */
export interface CustomAgentForm {
  readonly name: string;
  readonly jobTitle: string;
  readonly instructions: string;
  readonly capabilities: readonly AgentCapability[];
  /** Modèle Claude choisi (#125) : « Par défaut » ou un alias. */
  readonly model: ModelChoice;
  readonly color: string;
}

export interface CapabilityChoice {
  readonly id: AgentCapability;
  readonly label: string;
  readonly hint: string;
  /**
   * Étiquette de la capacité **cochée** : « Automatique » (sans demande) ou « Vous demande avant »
   * (l'agent attend votre accord à chaque usage). Décochée, c'est « Jamais » : `capabilityBadge`.
   */
  readonly badge: "Automatique" | "Vous demande avant";
}

/** Aide du formulaire : ce qui n'est pas coché est interdit, pas seulement soumis à l'accord (#69). */
export const CAPABILITIES_HINT =
  "Ce que vous ne cochez pas lui est interdit : il ou elle ne le fera jamais.";

/** Étiquette affichée à côté de la capacité, en texte : « Jamais » dès qu'elle n'est pas cochée. */
export function capabilityBadge(
  choice: CapabilityChoice,
  form: Pick<CustomAgentForm, "capabilities">,
): CapabilityChoice["badge"] | "Jamais" {
  return form.capabilities.includes(choice.id) ? choice.badge : "Jamais";
}

export const CAPABILITY_CHOICES: readonly CapabilityChoice[] = [
  {
    id: "read",
    label: CAPABILITY_LABELS.read,
    hint: "Ouvrir et chercher dans le projet du bureau.",
    badge: "Automatique",
  },
  {
    id: "edit",
    label: CAPABILITY_LABELS.edit,
    hint: "Écrire et corriger les fichiers du projet.",
    badge: "Vous demande avant",
  },
  {
    id: "web",
    label: CAPABILITY_LABELS.web,
    hint: "Lire une page pour se documenter.",
    badge: "Vous demande avant",
  },
  {
    id: "commands",
    label: CAPABILITY_LABELS.commands,
    hint: "Exécuter des commandes sur votre ordinateur.",
    badge: "Vous demande avant",
  },
];

export interface StarterTemplate {
  readonly id: string;
  readonly label: string;
  readonly jobTitle: string;
  readonly instructions: string;
  readonly capabilities: readonly AgentCapability[];
}

export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    id: "developer",
    label: "Développeur",
    jobTitle: "Développeur",
    instructions:
      "Tu lis le code existant avant de le modifier, tu respectes ses conventions et tu lances les tests après chaque changement.",
    capabilities: ["read", "edit", "commands"],
  },
  {
    id: "reviewer",
    label: "Relecteur",
    jobTitle: "Relecteur",
    instructions:
      "Tu relis le travail sans jamais le modifier : tu signales les erreurs, les risques et les oublis, en précisant où ils se trouvent.",
    capabilities: ["read"],
  },
  {
    id: "writer",
    label: "Rédacteur",
    jobTitle: "Rédacteur",
    instructions:
      "Tu écris des textes clairs et chaleureux. Tu soignes les titres, tu évites le jargon et tu restes fidèle à ce que tu as lu.",
    capabilities: ["read", "edit", "web"],
  },
  {
    id: "tester",
    label: "Testeur",
    jobTitle: "Testeur",
    instructions:
      "Tu lances les tests et les vérifications, tu reproduis les problèmes et tu rapportes des étapes claires, sans modifier les fichiers.",
    capabilities: ["read", "commands"],
  },
];

export function emptyForm(): CustomAgentForm {
  return {
    name: "",
    jobTitle: "",
    instructions: "",
    capabilities: ["read"],
    model: "sonnet",
    color: AGENT_COLORS[0]!,
  };
}

/** Un modèle remplit le métier, les consignes et les capacités ; le nom et la couleur restent. */
export function applyTemplate(form: CustomAgentForm, templateId: string): CustomAgentForm {
  const template = STARTER_TEMPLATES.find((candidate) => candidate.id === templateId);
  if (!template) return form;
  return {
    ...form,
    jobTitle: template.jobTitle,
    instructions: template.instructions,
    capabilities: template.capabilities,
  };
}

export function toggleCapability(form: CustomAgentForm, id: AgentCapability): CustomAgentForm {
  const capabilities = form.capabilities.includes(id)
    ? form.capabilities.filter((capability) => capability !== id)
    : [...form.capabilities, id];
  return { ...form, capabilities };
}

/** Même règle qu'à l'embauche : un modèle grisé pour le compte se replie sur « Par défaut ». */
export function formToDraft(
  form: CustomAgentForm,
  availability: ModelAvailability = { status: "unknown" },
): CustomProfileDraft {
  const model = effectiveModelChoice({ picked: form.model, recommended: form.model, availability });
  return { ...form, model };
}

/** Aperçu en direct de la carte de la boutique ; valeurs lisibles tant que la saisie est vide. */
export function previewCard(form: CustomAgentForm): ShopCard {
  const profile = customProfileToRecruitment({
    ...form,
    id: "preview",
    name: form.name.trim() || "Votre agent",
    jobTitle: form.jobTitle.trim() || "Son métier",
    createdAt: 0,
  });
  return shopCards([profile])[0]!;
}

export interface CreationErrors {
  /** Message par champ du domaine refusé par l'API. */
  readonly fields: Partial<Record<string, string>>;
  /** Message qui ne porte sur aucun champ. */
  readonly general: string | null;
}

export function describeCreationFailure(failure: OrganisationApiFailure): CreationErrors {
  if (failure.kind === "rejected") {
    return failure.field === undefined
      ? { fields: {}, general: failure.message }
      : { fields: { [failure.field]: failure.message }, general: null };
  }
  return {
    fields: {},
    general:
      "L'agent n'a pas pu être enregistré. Vérifiez que l'application tourne, puis réessayez.",
  };
}
