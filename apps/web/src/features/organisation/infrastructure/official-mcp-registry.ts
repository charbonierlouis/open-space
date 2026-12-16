import type { ConnectorRegistry, RegistryAnswer } from "../application/connector-registry";
import type {
  RegistryEntry,
  RegistryHeader,
  RegistryPackage,
  RegistryRemote,
} from "../domain/connector-registry";

/** Adresse publique du registre officiel MCP et version de son API (vérifiée à l'implémentation de #195). */
export const OFFICIAL_MCP_REGISTRY_URL = "https://registry.modelcontextprotocol.io";
const SERVERS_PATH = "/v0.1/servers";
const OFFICIAL_META = "io.modelcontextprotocol.registry/official";

/** Entrées demandées au registre (le domaine en garde au plus 10 après filtrage) et lues au plus. */
const REQUESTED_ENTRIES = 30;
const MAX_ENTRIES = 100;

export interface OfficialMcpRegistryOptions {
  /** `fetch` injecté : jamais d'appel réseau réel dans les tests. */
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
  readonly now: () => number;
  readonly baseUrl?: string;
  /** Délai total (en-têtes et corps), 5 s par défaut. */
  readonly timeoutMs?: number;
  /** Taille maximale du corps lu, 512 Kio par défaut. */
  readonly maxBytes?: number;
  /** Durée de conservation d'une réponse réussie, 60 s par défaut. */
  readonly cacheTtlMs?: number;
  readonly maxCacheEntries?: number;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";

/**
 * Adapter HTTP (côté serveur) du registre officiel MCP : requête à délai borné, corps lu en flux et
 * limité en taille, statut non 2xx ou JSON invalide = indisponible, aucune redirection suivie.
 * Seules les dernières versions actives sont gardées, et chaque entrée est RECOPIÉE champ par champ :
 * un champ inconnu ou une valeur d'exemple (en-tête, secret) ne traverse jamais. Un cache court en
 * mémoire (borné) épargne le registre ; une panne n'est jamais mise en cache.
 */
export class OfficialMcpRegistry implements ConnectorRegistry {
  private readonly cache = new Map<string, { at: number; answer: RegistryAnswer }>();
  /** Recherches en cours par clé de cache : des requêtes identiques simultanées partagent un seul appel. */
  private readonly inFlight = new Map<string, Promise<RegistryAnswer>>();
  private readonly options: Required<Omit<OfficialMcpRegistryOptions, "fetch" | "now">>;

  constructor(private readonly deps: OfficialMcpRegistryOptions) {
    this.options = {
      baseUrl: deps.baseUrl ?? OFFICIAL_MCP_REGISTRY_URL,
      timeoutMs: deps.timeoutMs ?? 5_000,
      maxBytes: deps.maxBytes ?? 512 * 1024,
      cacheTtlMs: deps.cacheTtlMs ?? 60_000,
      maxCacheEntries: deps.maxCacheEntries ?? 50,
    };
  }

  async search(rawQuery: string): Promise<RegistryAnswer> {
    const query = rawQuery.replace(/\s+/g, " ").trim();
    const key = query.toLowerCase();
    const cached = this.cache.get(key);
    if (cached && this.deps.now() - cached.at < this.options.cacheTtlMs) return cached.answer;
    this.cache.delete(key);
    const pending = this.inFlight.get(key);
    if (pending) return pending;
    const request = this.fetchEntries(query)
      .then((answer) => {
        if (answer.status === "ok") this.remember(key, answer);
        return answer;
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, request);
    return request;
  }

  private remember(key: string, answer: RegistryAnswer): void {
    while (this.cache.size >= this.options.maxCacheEntries) {
      const oldest = this.cache.keys().next();
      if (oldest.done) break;
      this.cache.delete(oldest.value);
    }
    this.cache.set(key, { at: this.deps.now(), answer });
  }

  private async fetchEntries(query: string): Promise<RegistryAnswer> {
    const url = new URL(SERVERS_PATH, this.options.baseUrl);
    url.searchParams.set("search", query);
    url.searchParams.set("version", "latest");
    url.searchParams.set("limit", String(REQUESTED_ENTRIES));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs);
    try {
      const response = await this.deps.fetch(url.toString(), {
        method: "GET",
        headers: { accept: "application/json" },
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return UNAVAILABLE;
      }
      const body = await this.readBounded(response);
      if (body === null) return UNAVAILABLE;
      return toAnswer(JSON.parse(body));
    } catch {
      return UNAVAILABLE;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Corps en texte, ou `null` s'il dépasse la taille permise (la lecture est alors interrompue). */
  private async readBounded(response: Response): Promise<string | null> {
    const max = this.options.maxBytes;
    const announced = Number(response.headers.get("content-length"));
    if (Number.isFinite(announced) && announced > max) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    if (response.body === null) return "";
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let received = 0;
    let body = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return body + decoder.decode();
      received += value.byteLength;
      if (received > max) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  }
}

const UNAVAILABLE: RegistryAnswer = { status: "unavailable" };

function toAnswer(payload: unknown): RegistryAnswer {
  if (!isObject(payload) || !Array.isArray(payload.servers)) return UNAVAILABLE;
  const entries: RegistryEntry[] = [];
  for (const item of payload.servers) {
    const entry = toEntry(item);
    if (entry !== null) entries.push(entry);
    if (entries.length === MAX_ENTRIES) break;
  }
  return { status: "ok", entries };
}

/** Une même entrée revient en plusieurs versions : seule la dernière, active, est gardée. */
function toEntry(item: unknown): RegistryEntry | null {
  if (!isObject(item) || !isObject(item.server) || !isObject(item._meta)) return null;
  const meta = item._meta[OFFICIAL_META];
  if (!isObject(meta) || meta.status !== "active" || meta.isLatest !== true) return null;
  const { server } = item;
  if (!text(server.name)) return null;
  return {
    name: server.name,
    ...(text(server.title) ? { title: server.title } : {}),
    description: text(server.description) ? server.description : "",
    remotes: list(server.remotes).flatMap(toRemote),
    packages: list(server.packages).flatMap(toPackage),
  };
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function toRemote(value: unknown): RegistryRemote[] {
  if (!isObject(value) || !text(value.type) || !text(value.url)) return [];
  return [{ type: value.type, url: value.url, headers: list(value.headers).flatMap(toHeader) }];
}

/** Le nom et deux drapeaux : la valeur d'un en-tête (souvent un exemple de secret) n'est jamais lue. */
function toHeader(value: unknown): RegistryHeader[] {
  if (!isObject(value) || !text(value.name)) return [];
  return [
    { name: value.name, isRequired: value.isRequired === true, isSecret: value.isSecret === true },
  ];
}

function toPackage(value: unknown): RegistryPackage[] {
  if (!isObject(value) || !text(value.registryType) || !text(value.identifier)) return [];
  return [{ registryType: value.registryType, identifier: value.identifier }];
}
