import type { HttpClient, HttpRequest, HttpResponse } from "./http-client";

export type HttpClientFailure =
  "timeout" | "too_large" | "redirect_refused" | "network" | "aborted";

/** Échec d'une requête : le message n'est que la raison (jamais l'adresse ni un morceau de réponse). */
export class HttpClientError extends Error {
  constructor(readonly reason: HttpClientFailure) {
    super(reason);
    this.name = "HttpClientError";
  }
}

export interface BoundedHttpClientOptions {
  /** `fetch` du système par défaut ; remplaçable pour les tests. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 1_000_000;
const MAX_REDIRECTS = 3;
/** Fin d'un événement SSE : ligne vide, quelle que soit la fin de ligne. */
const BLANK_LINE = /\r\n\r\n|\n\n|\r\r/;
const GET_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
/** Seules redirections qui conservent la méthode et le corps : les seules suivies hors GET. */
const METHOD_PRESERVING_REDIRECTS = new Set([307, 308]);

/**
 * Client HTTP borné (échanges OAuth, sonde d'adresse MCP) : délai et taille de réponse bornés, aucun
 * cookie ni en-tête implicite, redirections désactivées par défaut. Quand elles sont suivies : au plus
 * `MAX_REDIRECTS`, jamais vers un autre hôte, jamais de https vers http ; hors GET, seulement 307 et
 * 308 (méthode et corps conservés).
 */
export class BoundedHttpClient implements HttpClient {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;

  constructor(options: BoundedHttpClientOptions = {}) {
    this.fetchFn = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  }

  async send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse> {
    let target = new URL(request.url);
    const origin = target;
    for (let hops = 0; ; hops += 1) {
      const response = await this.once(target, request, signal);
      const followed =
        request.method === "GET" && request.strictRedirects !== true
          ? GET_REDIRECT_STATUSES
          : METHOD_PRESERVING_REDIRECTS;
      if (!followed.has(response.status) || !request.followRedirects) {
        return this.read(response, request, signal);
      }
      await response.body?.cancel().catch(() => undefined);
      const location = response.headers.get("location");
      if (hops >= MAX_REDIRECTS || location === null) throw new HttpClientError("redirect_refused");
      target = this.checkedRedirect(origin, target, location);
    }
  }

  private checkedRedirect(origin: URL, current: URL, location: string): URL {
    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      throw new HttpClientError("redirect_refused");
    }
    const downgrade = current.protocol === "https:" && next.protocol !== "https:";
    const supported = next.protocol === "https:" || next.protocol === "http:";
    if (!supported || downgrade || next.host !== origin.host) {
      throw new HttpClientError("redirect_refused");
    }
    return next;
  }

  private async once(
    url: URL,
    request: HttpRequest,
    signal: AbortSignal | undefined,
  ): Promise<Response> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const combined = signal ? AbortSignal.any([timeout, signal]) : timeout;
    try {
      return await this.fetchFn(url.href, {
        method: request.method,
        headers: { "User-Agent": "open-space-bridge", ...request.headers },
        ...(request.body === undefined ? {} : { body: request.body }),
        redirect: "manual",
        credentials: "omit",
        signal: combined,
      });
    } catch {
      throw this.failure(timeout, signal);
    }
  }

  private failure(timeout: AbortSignal, signal: AbortSignal | undefined): HttpClientError {
    if (signal?.aborted) return new HttpClientError("aborted");
    return new HttpClientError(timeout.aborted ? "timeout" : "network");
  }

  private async read(
    response: Response,
    request: HttpRequest,
    signal: AbortSignal | undefined,
  ): Promise<HttpResponse> {
    const maxBytes = request.maxBytes ?? this.maxBytes;
    const header = (name: string): string | undefined => response.headers.get(name) ?? undefined;
    if (request.discardBody === true || request.readBodyWhen?.(response.status) === false) {
      await response.body?.cancel().catch(() => undefined);
      return { status: response.status, header, text: "" };
    }
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new HttpClientError("too_large");
    }
    const timeout = AbortSignal.timeout(this.timeoutMs);
    // Décodage incrémental : un caractère multi-octets coupé entre deux morceaux reste lisible.
    const decoder = new TextDecoder();
    let text = "";
    let size = 0;
    const reader = response.body?.getReader();
    // Une seule promesse d'interruption pour toute la lecture ; ses écouteurs sont retirés à la fin.
    let stop = () => {};
    const interrupted = new Promise<never>((_, reject) => {
      stop = () => reject(this.failure(timeout, signal));
      if (timeout.aborted || signal?.aborted) stop();
      timeout.addEventListener("abort", stop, { once: true });
      signal?.addEventListener("abort", stop, { once: true });
    });
    interrupted.catch(() => undefined);
    try {
      while (reader) {
        const next = await Promise.race([reader.read(), interrupted]);
        if (next.done) break;
        size += next.value.byteLength;
        if (size > maxBytes) throw new HttpClientError("too_large");
        const decoded = decoder.decode(next.value, { stream: true });
        text += decoded;
        // `stopWhen` ne juge que des événements complets : testé seulement quand une ligne vide
        // vient d'arriver (même à cheval sur deux morceaux).
        const tail = text.slice(-(decoded.length + 3));
        if (request.stopWhen && BLANK_LINE.test(tail) && request.stopWhen(text)) {
          // Assez lu : le flux (peut-être sans fin) est coupé.
          await reader?.cancel().catch(() => undefined);
          break;
        }
      }
    } catch (err) {
      await reader?.cancel().catch(() => undefined);
      throw err instanceof HttpClientError ? err : new HttpClientError("network");
    } finally {
      timeout.removeEventListener("abort", stop);
      signal?.removeEventListener("abort", stop);
    }
    return {
      status: response.status,
      header,
      text: text + decoder.decode(),
    };
  }
}
