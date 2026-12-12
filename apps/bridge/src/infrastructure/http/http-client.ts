export interface HttpRequest {
  url: string;
  method: "GET" | "POST" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  /**
   * Suivre les redirections : jamais vers un autre hôte ni de https vers http. Un GET suit les 301,
   * 302, 303, 307 et 308 ; un POST ou un DELETE seulement les 307 et 308 (méthode et corps conservés).
   * Faux : la réponse 3xx est rendue telle quelle, jamais suivie (un code ou un secret ne suit pas
   * une redirection).
   */
  followRedirects: boolean;
  /** Rend la main dès les en-têtes, sans lire le corps (flux sans fin d'un point d'accès SSE). */
  discardBody?: boolean;
  /** Redirections : seulement 307 et 308 (méthode conservée), même pour un GET. */
  strictRedirects?: boolean;
  /**
   * Lit le corps seulement si ce prédicat est vrai pour le statut ; sinon il est abandonné (texte
   * vide), sans erreur de taille (un 401 ou un 503 peut porter une page démesurée).
   */
  readBodyWhen?: (status: number) => boolean;
  /** Taille maximale du corps pour cette requête (par défaut : celle du client). */
  maxBytes?: number;
  /**
   * Arrêt de lecture : appelée avec le texte déjà lu ; vrai, la lecture s'arrête et le flux est coupé
   * (la réponse rend le texte lu jusque-là).
   */
  stopWhen?: (text: string) => boolean;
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
