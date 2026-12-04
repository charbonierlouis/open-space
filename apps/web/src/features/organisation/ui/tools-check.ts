import type { ToolRef } from "../domain/tool";
import { toolsToCheck } from "./tool-link-state";

/**
 * Empreinte stable des outils dont l'état se demande au bridge : deux tableaux de même contenu
 * donnent la même clé (l'identité du tableau ou des fonctions ne compte pas), l'ordre non plus.
 */
export function toolsCheckKey(tools: readonly ToolRef[]): string {
  return JSON.stringify(
    toolsToCheck(tools)
      .map((tool) => [
        tool.id,
        tool.kind,
        tool.name,
        tool.transport,
        tool.url,
        tool.command,
        tool.path,
      ])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
}

/**
 * Faut-il envoyer `tools.check` ? Oui quand le bridge est relié, le catalogue chargé (`next` non nul)
 * et que la clé diffère de la dernière envoyée (`previous`, remis à `null` à la déconnexion).
 * Les réponses du bridge ne changent pas la clé : pas de boucle.
 */
export function shouldCheckTools(input: {
  readonly previous: string | null;
  readonly next: string | null;
  readonly connected: boolean;
}): boolean {
  return input.connected && input.next !== null && input.next !== input.previous;
}
