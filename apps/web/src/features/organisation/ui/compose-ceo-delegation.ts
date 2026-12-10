import { CeoDelegation } from "../application/ceo-delegation";
import type { OrganisationApi } from "../application/organisation-api";
import type { DispatchGate } from "../application/task-execution";
import type { TaskView } from "../domain/task";
import { BridgeCeoDecisionLink } from "../infrastructure/bridge-ceo-decision-link";
import type { ChannelLike } from "../infrastructure/bridge-task-execution-link";
import { HttpOrganisationApi } from "../infrastructure/http-organisation-api";
import { CryptoIdGenerator } from "../infrastructure/system/crypto-id-generator";
import { browserFetch } from "./browser-fetch";

/**
 * Racine de composition de la répartition par le CEO côté navigateur : la couche anti-corruption sur
 * le canal du bridge, l'API locale par `fetch` et le cas d'usage. Rien n'est écouté avant `start()`.
 * `autoAssign` lit le réglage « Laisser le CEO confier directement » ; `onAssigned` relit les
 * tâches et demande une répartition (la tâche vient de changer de bureau et d'agent).
 */
export function composeCeoDelegation(
  channel: ChannelLike,
  deps: {
    api?: Pick<OrganisationApi, "listCeoTeam" | "assignTaskFromCeo">;
    autoAssign: () => boolean;
    onAssigned: (task: TaskView) => void;
    /** Pause de l'utilisation de Claude (#15) : fermée, la demande attend la reprise. */
    gate?: DispatchGate;
  },
): CeoDelegation {
  return new CeoDelegation({
    api: deps.api ?? new HttpOrganisationApi(browserFetch),
    link: new BridgeCeoDecisionLink(channel),
    ids: new CryptoIdGenerator(),
    autoAssign: deps.autoAssign,
    onAssigned: deps.onAssigned,
    ...(deps.gate && { gate: deps.gate }),
  });
}
