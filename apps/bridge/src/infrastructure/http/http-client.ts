export interface HttpRequest {
  url: string;
  method: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  /**
   * Suivre les redirections (GET seulement) : jamais vers un autre hôte ni de https vers http.
   * Faux : la réponse 3xx est rendue telle quelle, jamais suivie (un code ou un secret ne suit pas
   * une redirection).
   */
  followRedirects: boolean;
  /** Rend la main dès les en-têtes, sans lire le corps (flux sans fin d'un point d'accès SSE). */
  discardBody?: boolean;
}

export interface HttpResponse {
  status: number;
  header(name: string): string | undefined;
  /** Corps décodé en texte ; vide avec `discardBody`. */
  text: string;
}

/** Client HTTP borné des adapters OAuth : délai, taille, redirections, jamais d'identité implicite. */
export interface HttpClient {
  /** Lève `HttpClientError` (délai, taille, redirection refusée, réseau, arrêt). */
  send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse>;
}
