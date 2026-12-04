import { AGENT_COLORS } from "../domain/agent-palette";
import {
  customProfileToRecruitment,
  modelChoiceFromSpeed,
  type CapabilityId,
  type CustomProfileDraft,
  type Speed,
} from "../domain/custom-profile";
import type { OrganisationApiFailure } from "../application/organisation-api";
import { shopCards, type ShopCard } from "./shop-view";

// Modèle de vue du formulaire « Créer un agent » : libellés en mots simples (jamais « tools » ni
// « modèle ») et état du formulaire, purs. Les règles (bornes, capacités, rapidité) sont celles du
// domaine : le formulaire ne les redit pas.

/** Saisie du formulaire. */
export interface CustomAgentForm {
  readonly name: string;
  readonly jobTitle: string;
  readonly instructions: string;
  readonly capabilities: readonly CapabilityId[];
  readonly speed: Speed;
  readonly color: string;
}

export interface CapabilityChoice {
  readonly id: CapabilityId;
  readonly label: string;
  readonly hint: string;
  /** « Libre » : sans demande ; « Vous demande avant » : l'agent attend votre accord à chaque usage. */
  readonly badge: "Libre" | "Vous demande avant";
}

export const CAPABILITY_CHOICES: readonly CapabilityChoice[] = [
  {
    id: "read",
    label: "Lire vos fichiers",
    hint: "Ouvrir et chercher dans le projet du bureau.",
    badge: "Libre",
  },
  {
    id: "edit",
    label: "Modifier des fichiers",
    hint: "Écrire et corriger les fichiers du projet.",
    badge: "Vous demande avant",
  },
  {
    id: "web",
    label: "Consulter des sites web",
    hint: "Lire une page pour se documenter.",
    badge: "Vous demande avant",
  },
  {
    id: "commands",
    label: "Lancer des commandes",
    hint: "Exécuter des commandes sur votre ordinateur.",
    badge: "Vous demande avant",
  },
];

export const SPEED_CHOICES: readonly { readonly id: Speed; readonly label: string }[] = [
  { id: "fast", label: "Rapide" },
  { id: "balanced", label: "Équilibré" },
  { id: "capable", label: "Le plus capable" },
];

export interface StarterTemplate {
  readonly id: string;
  readonly label: string;
  readonly jobTitle: string;
  readonly instructions: string;
  readonly capabilities: readonly CapabilityId[];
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
    speed: "balanced",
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

export function toggleCapability(form: CustomAgentForm, id: CapabilityId): CustomAgentForm {
  const capabilities = form.capabilities.includes(id)
    ? form.capabilities.filter((capability) => capability !== id)
    : [...form.capabilities, id];
  return { ...form, capabilities };
}

export function formToDraft({ speed, ...form }: CustomAgentForm): CustomProfileDraft {
  // Provisoire (#125) : le formulaire garde ses trois rapidités, traduites en alias de modèle.
  return { ...form, model: modelChoiceFromSpeed(speed) };
}

/** Aperçu en direct de la carte de la boutique ; valeurs lisibles tant que la saisie est vide. */
export function previewCard({ speed, ...form }: CustomAgentForm): ShopCard {
  const profile = customProfileToRecruitment({
    ...form,
    model: modelChoiceFromSpeed(speed),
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
