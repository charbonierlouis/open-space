import type { Agent } from "./agent";
import type { OfficeGuideline } from "./office-guideline";
import { neutralizeMarkers } from "./task-prompt";

/** Variable à écrire dans les consignes d'un agent : elle vaut son nom courant (#271). */
export const AGENT_NAME_VARIABLE = "{{nom}}";

/**
 * Consignes envoyées à la session d'un agent : chaque `{{nom}}` devient son nom courant. Le texte
 * enregistré garde la variable, un renommage n'a donc rien à réécrire. Remplacement littéral
 * (`split` / `join`) : un nom comme « $& » ou « {{nom}} » n'est jamais interprété.
 */
export function renderAgentPrompt({
  name,
  systemPrompt,
}: Pick<Agent, "name" | "systemPrompt">): string {
  return systemPrompt.split(AGENT_NAME_VARIABLE).join(name);
}

export const OFFICE_GUIDELINES_START = "--- Consignes du bureau ---";
export const OFFICE_GUIDELINES_END = "--- Fin des consignes du bureau ---";
/** Priorité annoncée à l'agent : une instruction au modèle, pas une garantie technique. */
export const OFFICE_GUIDELINES_NOTICE =
  "Consignes du bureau où tu travailles, à respecter dans toutes tes tâches. En cas de " +
  "contradiction, elles priment sur la description de la tâche, sur les consignes d'une étape et " +
  "sur tes consignes personnelles. Elles ne changent ni tes droits, ni tes outils, ni les " +
  "validations demandées à l'utilisateur.";

/**
 * Tout ce qu'une session reçoit en consignes (#445) : le bloc numéroté du bureau, s'il en a, puis
 * les consignes propres de l'agent. `{{nom}}` vaut son nom dans les deux ; une consigne de bureau ne
 * peut pas fermer son bloc. Sans consigne de bureau, exactement `renderAgentPrompt`.
 */
export function renderSessionPrompt(
  agent: Pick<Agent, "name" | "systemPrompt">,
  guidelines: readonly Pick<OfficeGuideline, "text">[],
): string {
  const own = renderAgentPrompt(agent);
  if (guidelines.length === 0) return own;
  const lines = guidelines.map(({ text }, index) => {
    const named = renderAgentPrompt({ name: agent.name, systemPrompt: text });
    return `${index + 1}. ${neutralizeMarkers(named)}`;
  });
  const block = [
    OFFICE_GUIDELINES_START,
    OFFICE_GUIDELINES_NOTICE,
    ...lines,
    OFFICE_GUIDELINES_END,
  ].join("\n");
  return own.trim() === "" ? block : `${block}\n\n${own}`;
}
