import type { DismissalStore } from "../application/ports";
import type { Dismissals } from "../domain/usage-alert";

const KEY = "open-space:usage-dismissals";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function toEntry(value: unknown): Dismissals["session"] {
  if (!isObject(value)) return undefined;
  const { level, resetsAt } = value;
  if (level !== "near_limit" && level !== "limit_reached" && level !== "normal") return undefined;
  if (resetsAt !== null && !(typeof resetsAt === "number" && Number.isSafeInteger(resetsAt))) {
    return undefined;
  }
  return { level, resetsAt };
}

/**
 * « Compris » dans le `localStorage` du navigateur (par fenêtre et remise à zéro). Tout accès est
 * protégé : stockage refusé, plein ou contenu illisible valent « rien d'acquitté ».
 */
export class LocalDismissalStore implements DismissalStore {
  constructor(
    private readonly storage: () => Pick<Storage, "getItem" | "setItem"> = () => localStorage,
  ) {}

  load(): Dismissals {
    try {
      const raw = this.storage().getItem(KEY);
      if (raw === null) return {};
      const parsed: unknown = JSON.parse(raw);
      if (!isObject(parsed)) return {};
      const session = toEntry(parsed.session);
      const week = toEntry(parsed.week);
      return { ...(session && { session }), ...(week && { week }) };
    } catch {
      return {};
    }
  }

  save(dismissals: Dismissals): void {
    try {
      this.storage().setItem(KEY, JSON.stringify(dismissals));
    } catch {
      // Stockage indisponible : l'alerte reviendra au prochain chargement, sans autre conséquence.
    }
  }
}
