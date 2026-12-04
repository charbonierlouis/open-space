import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import {
  MODEL_CHOICES,
  isSelectable,
  modelChoiceOf,
  type ModelAvailability,
  type ModelChoice,
} from "../domain/model-choice";
import { agentGoneMessage } from "./agent-sheet-view";
import { NOT_READY_MESSAGE } from "./office-errors-view";

// Modèle de vue du choix « Modèle Claude » (#125), partagé par « Créer un agent », l'embauche et la
// fiche d'un agent : libellés en mots simples, jauges décrites en texte, badge « Conseillé », choix
// grisés avec explication. Pur : aucun identifiant de version n'est jamais affiché.

export type GaugeId = "speed" | "power" | "consumption";

/** Une jauge, toujours doublée de son texte (la jauge visuelle seule ne se lit pas). */
export interface GaugeView {
  readonly id: GaugeId;
  readonly label: string;
  /** 1 à 3 : ce que la jauge dessine. */
  readonly level: 1 | 2 | 3;
  /** « Rapidité : très rapide (3 sur 3) ». */
  readonly text: string;
}

export interface ModelOptionView {
  readonly choice: ModelChoice;
  readonly label: string;
  /** Résumé d'un trait : « Rapide et économe ». */
  readonly tagline: string;
  /** Une phrase en mots simples. */
  readonly description: string;
  /** Trois jauges ; aucune pour « Par défaut » (tout dépend du modèle du compte). */
  readonly gauges: readonly GaugeView[];
  /** Les jauges en une phrase, pour les lecteurs d'écran (`aria-describedby`). */
  readonly summary: string;
  readonly badge: "Conseillé" | null;
  readonly selected: boolean;
  /** Inaccessible au compte : grisé, avec `unavailableReason`. */
  readonly disabled: boolean;
  readonly unavailableReason: string | null;
}

export interface ModelChoiceView {
  readonly options: readonly ModelOptionView[];
  /** Le modèle déjà en base n'est pas un des choix : on le dit, sans l'identifiant. */
  readonly custom: { readonly label: string; readonly note: string } | null;
}

export const UNAVAILABLE_REASON = "Votre compte Claude n'a pas accès à ce modèle pour le moment.";
export const CUSTOM_MODEL_LABEL = "Modèle personnalisé";
const CUSTOM_MODEL_NOTE =
  "Cet agent utilise un modèle qui n'est pas dans cette liste. En choisir un ici le remplacera.";

const GAUGE_LABELS: Readonly<Record<GaugeId, string>> = {
  speed: "Rapidité",
  power: "Puissance",
  consumption: "Consommation",
};

const GAUGE_WORDS: Readonly<Record<GaugeId, readonly [string, string, string]>> = {
  speed: ["plus posé", "rapide", "très rapide"],
  power: ["correcte", "élevée", "maximale"],
  consumption: ["faible", "modérée", "élevée"],
};

type Levels = readonly [1 | 2 | 3, 1 | 2 | 3, 1 | 2 | 3];

const gauges = ([speed, power, consumption]: Levels): GaugeView[] =>
  (
    [
      ["speed", speed],
      ["power", power],
      ["consumption", consumption],
    ] as const
  ).map(([id, level]) => ({
    id,
    label: GAUGE_LABELS[id],
    level,
    text: `${GAUGE_LABELS[id]} : ${GAUGE_WORDS[id][level - 1]} (${level} sur 3)`,
  }));

interface Presentation {
  readonly label: string;
  readonly tagline: string;
  readonly description: string;
  readonly levels: Levels | null;
}

const PRESENTATION: Readonly<Record<ModelChoice, Presentation>> = {
  default: {
    label: "Par défaut",
    tagline: "Suit le modèle par défaut de votre compte",
    description:
      "L'agent utilise le modèle par défaut de votre compte Claude, et suit ses changements.",
    levels: null,
  },
  haiku: {
    label: "Haiku",
    tagline: "Rapide et économe",
    description: "Pour les tâches simples et fréquentes : il répond vite et consomme peu.",
    levels: [3, 1, 1],
  },
  sonnet: {
    label: "Sonnet",
    tagline: "Équilibré",
    description: "Un bon compromis pour la plupart des tâches : assez rapide et assez capable.",
    levels: [2, 2, 2],
  },
  opus: {
    label: "Opus",
    tagline: "Le plus capable",
    description:
      "Pour les tâches difficiles : il réfléchit plus longtemps et consomme davantage de votre abonnement.",
    levels: [1, 3, 3],
  },
};

/**
 * Les quatre choix, avec le choix courant coché (`custom` : aucun), le modèle conseillé badgé et les
 * modèles inaccessibles au compte grisés. Une vérification inconnue ne grise rien.
 */
export function modelChoiceView(input: {
  readonly selected: ModelChoice | "custom";
  readonly recommended: ModelChoice | null;
  readonly availability: ModelAvailability;
}): ModelChoiceView {
  const options = MODEL_CHOICES.map((choice): ModelOptionView => {
    const presentation = PRESENTATION[choice];
    const choiceGauges = presentation.levels === null ? [] : gauges(presentation.levels);
    const selectable = isSelectable(choice, input.availability);
    return {
      choice,
      label: presentation.label,
      tagline: presentation.tagline,
      description: presentation.description,
      gauges: choiceGauges,
      summary:
        choiceGauges.length === 0
          ? presentation.tagline + "."
          : choiceGauges.map((gauge) => `${gauge.text}.`).join(" "),
      badge: input.recommended === choice ? "Conseillé" : null,
      selected: input.selected === choice,
      disabled: !selectable,
      unavailableReason: selectable ? null : UNAVAILABLE_REASON,
    };
  });
  return {
    options,
    custom:
      input.selected === "custom" ? { label: CUSTOM_MODEL_LABEL, note: CUSTOM_MODEL_NOTE } : null,
  };
}

/**
 * Le choix retenu à l'embauche : celui de l'utilisateur, sinon le modèle conseillé du profil. S'il n'est
 * pas accessible au compte, on retombe sur le modèle par défaut (jamais un choix grisé).
 */
export function effectiveModelChoice(input: {
  readonly picked: ModelChoice | null;
  readonly recommended: ModelChoice;
  readonly availability: ModelAvailability;
}): ModelChoice {
  const candidate = input.picked ?? input.recommended;
  return isSelectable(candidate, input.availability) ? candidate : "default";
}

/** Le badge du modèle d'un agent (fiche, « Mon équipe ») : un mot, jamais l'identifiant stocké. */
export function modelBadgeLabel(model: string): string {
  const choice = modelChoiceOf(model);
  return choice === "custom" ? CUSTOM_MODEL_LABEL : PRESENTATION[choice].label;
}

export const MODEL_EFFECT_NOTE =
  "Le nouveau modèle sera utilisé dès la prochaine tâche. Une tâche en cours garde son modèle.";

/** Confirmation après un changement réussi : dit quand il prend effet. */
export function modelChangedMessage(name: string, choice: ModelChoice): string {
  const model =
    choice === "default" ? "le modèle par défaut de votre compte" : PRESENTATION[choice].label;
  return `${name} utilisera ${model} dès la prochaine tâche. Une tâche en cours garde son modèle.`;
}

/** Explique en français l'échec d'un changement de modèle (jamais le code technique). */
export function describeModelChangeFailure(failure: AgentChangeFailure, name: string): string {
  switch (failure.kind) {
    case "invalid":
      return Object.values(failure.errors).join(" ");
    case "unavailable":
      return "Le serveur n'a pas répondu : le modèle n'a peut-être pas changé (la liste a été relue).";
    case "not_ready":
      return NOT_READY_MESSAGE;
    case "rejected":
      switch (failure.code) {
        case "ceo_locked":
          return "Le modèle du CEO ne peut pas être modifié : c'est un agent système.";
        case "not_found":
          return agentGoneMessage(name);
        default:
          return failure.message;
      }
  }
}
