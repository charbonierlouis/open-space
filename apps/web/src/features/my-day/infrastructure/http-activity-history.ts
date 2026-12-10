import type { ActivityHistory } from "../application/ports";
import type { JournalRecord } from "../domain/day-summary";

/** Pages lues au plus (100 entrées chacune) : borne le coût d'une lecture sur un journal très actif. */
export const MAX_ACTIVITY_PAGES = 10;
const PAGE_SIZE = 100;

type FetchLike = (url: string) => Promise<Response>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function toRecord(value: unknown): (JournalRecord & { id: string }) | null {
  if (!isObject(value)) return null;
  const { id, at, kind, agentId, taskId } = value;
  if (typeof id !== "string" || typeof at !== "number" || !Number.isFinite(at)) return null;
  if (typeof kind !== "string") return null;
  return {
    id,
    at,
    kind,
    agentId: typeof agentId === "string" ? agentId : null,
    taskId: typeof taskId === "string" ? taskId : null,
  };
}

/** Lit `/api/activity` (journal de l'entreprise, du plus récent au plus ancien) jusqu'à `from`. */
export class HttpActivityHistory implements ActivityHistory {
  constructor(private readonly fetchJson: FetchLike) {}

  async since(from: number): Promise<{ records: JournalRecord[]; truncated: boolean } | null> {
    const records: JournalRecord[] = [];
    let cursor: string | null = null;
    try {
      for (let page = 0; page < MAX_ACTIVITY_PAGES; page += 1) {
        const query: string = `limit=${PAGE_SIZE}${cursor === null ? "" : `&before=${encodeURIComponent(cursor)}`}`;
        const response = await this.fetchJson(`/api/activity?${query}`);
        if (!response.ok) return null;
        const body: unknown = await response.json();
        if (!isObject(body) || !Array.isArray(body.entries)) return null;
        const entries = body.entries.map(toRecord).filter((entry) => entry !== null);
        for (const { at, kind, agentId, taskId } of entries) {
          if (at >= from) records.push({ at, kind, agentId, taskId });
        }
        const oldest = entries[entries.length - 1];
        const next = body.nextCursor;
        // Une page qui atteint la borne est la dernière utile ; sans curseur, le journal est épuisé.
        if (typeof next !== "string" || !oldest || oldest.at < from) {
          return { records, truncated: false };
        }
        cursor = next;
      }
      // Plafond de pages atteint avant la borne : les entrées plus anciennes manquent.
      return { records, truncated: true };
    } catch {
      return null;
    }
  }
}
