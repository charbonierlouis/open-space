import type { Id, ToolLinkMethod } from "@open-space/shared/domain";
import type { ToolLinkReport } from "../domain/tool-link";
import type { ToolRef } from "../domain/tool";

/** Ce que la liaison des outils signale : état d'un outil, état de plusieurs, outils ignorés, perte du lien. */
export type ToolLinkNotice =
  /** Changement d'état d'un outil (diffusé par le bridge). */
  | { readonly type: "status"; readonly report: ToolLinkReport }
  /** Réponse à `check` : un état par outil demandé. */
  | { readonly type: "checked"; readonly reports: readonly ToolLinkReport[] }
  /** Outils que la session d'une tâche n'a pas chargés, avec leur état (jamais « relié »). */
  | {
      readonly type: "unavailable";
      readonly taskId: Id;
      readonly reports: readonly ToolLinkReport[];
    }
  /** La liaison avec l'ordinateur est perdue : les états connus ne sont plus fiables. */
  | { readonly type: "unlinked" };

/**
 * Port vers la liaison des outils de l'ordinateur (le bridge, derrière une couche anti-corruption).
 * Les deux commandes renvoient `false` si rien n'est parti (ordinateur non relié, outil inutilisable).
 */
export interface ToolLinkBridge {
  /** DEMANDE de liaison : jamais un accord, l'utilisateur répond sur l'ordinateur (terminal ou app de bureau). */
  link(tool: ToolRef, method?: ToolLinkMethod): boolean;
  /** Demande l'état de ces outils, sans effet de bord ; la réponse arrive par `subscribe`. */
  check(tools: readonly ToolRef[]): boolean;
  subscribe(listener: (notice: ToolLinkNotice) => void): () => void;
}
