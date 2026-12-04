import { MODEL_ALIASES, type ModelAlias } from "@open-space/shared/domain";
import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

/**
 * Choix de modèle d'un agent (#125) : le modèle par défaut du compte (`"default"`, stocké `""`) ou un
 * alias de modèle. Aucun identifiant de version n'est figé : le SDK résout l'alias vers la dernière
 * version accessible au compte.
 */
export type ModelChoice = "default" | ModelAlias;

export const MODEL_CHOICES: readonly ModelChoice[] = ["default", ...MODEL_ALIASES];

const isAlias = (value: string): value is ModelAlias =>
  (MODEL_ALIASES as readonly string[]).includes(value);

/**
 * Modèles accessibles au compte, tels que l'interface les connaît : `unknown` (vérification échouée ou
 * pas encore faite) ne grise rien. Même forme que `ModelAvailability` du protocole, que l'interface
 * traduit (le domaine n'importe pas les contrats de transport).
 */
export type ModelAvailability =
  | { readonly status: "known"; readonly available: readonly ModelAlias[] }
  | { readonly status: "unknown" };

/** Valeur stockée (`Agent.model`) d'un choix : `""` pour le modèle par défaut. */
export function modelChoiceToModel(choice: ModelChoice): string {
  return choice === "default" ? "" : choice;
}

/**
 * Choix correspondant à un `Agent.model` stocké ; `custom` pour tout autre identifiant déjà en base
 * (il continue de fonctionner, sans jamais être réécrit).
 */
export function modelChoiceOf(model: string): ModelChoice | "custom" {
  if (model === "") return "default";
  return isAlias(model) ? model : "custom";
}

/**
 * Le choix est-il proposé tel quel ? Le modèle par défaut toujours ; modèles accessibles inconnus :
 * tout ; sinon seulement ceux de la liste. Sert à l'affichage : le serveur ne refuse jamais un alias
 * pour cette raison.
 */
export function isSelectable(choice: ModelChoice, availability: ModelAvailability): boolean {
  if (choice === "default" || availability.status === "unknown") return true;
  return availability.available.includes(choice);
}

/** Écriture : seuls `""` et les alias sont acceptés (texte rogné) ; renvoie la valeur à stocker. */
export function checkModelChoice(raw: string): Result<string, OrganisationError> {
  const model = raw.trim();
  if (model !== "" && !isAlias(model)) {
    return invalid("model", "Choisissez le modèle par défaut, Haiku, Sonnet ou Opus.");
  }
  return ok(model);
}
