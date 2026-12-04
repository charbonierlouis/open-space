import { MODEL_ALIASES, type ModelAlias } from "@open-space/shared/domain";
import type { ModelAvailabilityBridge } from "../application/model-availability-bridge";
import type { ModelAvailability } from "../domain/model-choice";
import type { ChannelLike } from "./bridge-task-execution-link";

const UNKNOWN: ModelAvailability = { status: "unknown" };
const ALIASES: ReadonlySet<string> = new Set(MODEL_ALIASES);
/** Une liste plus longue que les alias connus (sans doublon) n'est pas celle du protocole. */
const MAX_AVAILABLE = MODEL_ALIASES.length * 4;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `models` d'un `models.checked` (DTO non fiable) → modèles accessibles. Tout ce qui n'est pas exactement
 * la forme du protocole (élément hors alias, liste vide ou démesurée, statut inconnu) devient `unknown` :
 * mieux vaut tout proposer que griser à tort.
 */
export function toModelAvailability(models: unknown): ModelAvailability {
  if (!isObject(models) || models.status !== "known") return UNKNOWN;
  const { available } = models;
  if (!Array.isArray(available) || available.length > MAX_AVAILABLE) return UNKNOWN;
  if (
    !available.every((item): item is ModelAlias => typeof item === "string" && ALIASES.has(item))
  ) {
    return UNKNOWN;
  }
  const unique = [...new Set(available)];
  return unique.length === 0 ? UNKNOWN : { status: "known", available: unique };
}

/**
 * Couche anti-corruption : les modèles accessibles au compte, vus à travers le canal vers le bridge
 * (`models.check` → `models.checked`). Aucun identifiant de version ne transite : seulement des alias.
 */
export class BridgeModelAvailability implements ModelAvailabilityBridge {
  constructor(private readonly channel: ChannelLike) {}

  check(): boolean {
    return this.channel.post({ type: "models.check" });
  }

  subscribe(listener: (availability: ModelAvailability) => void): () => void {
    return this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") return listener(UNKNOWN);
      // Un message rejoué est ancien (session précédente) : jamais une vérification fraîche.
      if (signal.replayed || signal.message.type !== "models.checked") return;
      listener(toModelAvailability(signal.message.models));
    });
  }
}
