import type { Agent } from "./agent";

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
