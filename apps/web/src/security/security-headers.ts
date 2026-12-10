/**
 * En-têtes de sécurité de l'app, posés par le proxy (`createProxy`) à chaque réponse. Fonctions
 * pures, testées à part.
 *
 * Choix 1 : CSP statique plutôt que nonce. Un nonce impose le rendu dynamique de toutes les pages
 * et est incompatible avec `cacheComponents` / le prérendu partiel utilisés ici (doc Next 16,
 * « Content Security Policy »). La page reste donc statique.
 *
 * Choix 2 : posée par le proxy (à l'exécution) et non par `headers()` de `next.config.ts` (figé au
 * build). Le proxy s'exécute avant le cache : le prérendu n'est pas touché, et une clé publique
 * Clerk fournie seulement au démarrage ouvre bien la CSP à Clerk. Le proxy couvre les pages, les
 * redirections et `/api/*` (voir son `matcher`) ; les fichiers statiques n'ont pas besoin de CSP.
 */

export interface SecurityHeadersOptions {
  /** Mode développement (`next dev`). */
  isDev: boolean;
  /** Production (`NODE_ENV=production`) : seul cas où HSTS est envoyé. */
  production?: boolean;
  /**
   * Clé publique Clerk (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`) : quand elle est lisible, la CSP
   * s'ouvre à l'API frontale de Clerk et au contrôle anti-robot, et à rien d'autre.
   */
  clerkPublishableKey?: string;
}

/**
 * Hôte de l'API frontale de Clerk, lu dans la clé publique (`pk_test_` / `pk_live_` suivi du
 * domaine en base64 et d'un « $ »). `null` si la clé est absente, illisible ou ne donne pas un nom
 * d'hôte valide : la CSP ne s'ouvre jamais sur une valeur douteuse.
 */
export function clerkFrontendApiHost(publishableKey: string | undefined): string | null {
  const encoded = publishableKey?.match(/^pk_(?:test|live)_([A-Za-z0-9+/=_-]+)$/)?.[1];
  if (!encoded) return null;
  const host = Buffer.from(encoded, "base64").toString("utf8").replace(/\$$/, "");
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(host) && host.includes(".") ? host : null;
}

export function buildContentSecurityPolicy({
  isDev,
  clerkPublishableKey,
}: SecurityHeadersOptions): string {
  const clerkHost = clerkFrontendApiHost(clerkPublishableKey);
  const clerk = clerkHost ? `https://${clerkHost}` : null;
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'unsafe-inline' : Next injecte des scripts inline d'amorçage (flux RSC `self.__next_f`) dans
    // le HTML statique, impossibles à nonce-r sans rendu dynamique. Atténuation : aucune origine
    // externe, `object-src 'none'`, `connect-src` restreint (pas d'exfiltration vers Internet).
    // 'unsafe-eval' : uniquement en dev (React reconstruit les piles d'erreurs serveur avec eval).
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      ...(isDev ? ["'unsafe-eval'"] : []),
      ...(clerk ? [clerk, "https://challenges.cloudflare.com"] : []),
    ],
    // 'unsafe-inline' : Next et next/font injectent des balises <style> / attributs style inline.
    "style-src": ["'self'", "'unsafe-inline'"],
    // Livrables (#124) : le document `srcdoc` d'un livrable HTML hérite de cette politique, ses polices
    // `data:` ne doivent pas être bloquées (le réseau l'est par sa propre CSP : voir
    // `deliverable-html-frame.ts`).
    "font-src": ["'self'", "data:"],
    "img-src": ["'self'", "data:", ...(clerk ? ["https://img.clerk.com"] : [])],
    // Livrables audio et vidéo (#153) : lus depuis une adresse `blob:` créée dans le navigateur (le
    // contenu vient de l'ordinateur de l'utilisateur, jamais d'une adresse distante).
    "media-src": ["'self'", "blob:"],
    // Le bridge est local : WebSocket vers 127.0.0.1 / localhost sur n'importe quel port.
    "connect-src": [
      "'self'",
      "ws://127.0.0.1:*",
      "ws://localhost:*",
      ...(clerk ? [clerk, "https://clerk-telemetry.com"] : []),
    ],
    "frame-ancestors": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "object-src": ["'none'"],
  };
  // Livrables (#124) : le lecteur PDF du navigateur s'ouvre dans un cadre `blob:` (contenu lu sur
  // l'ordinateur, jamais une adresse distante) ; aucun autre cadre, sauf Clerk ci-dessous.
  // Attention : `frame-src blob:` autorise TOUT `blob:` de l'app. Le cadre PDF n'a pas de `sandbox`
  // mais un type figé `application/pdf` (pas de reniflage HTML) : ne jamais encadrer un `blob:`
  // `text/html` hors `sandbox`. Risque résiduel : une boucle infinie dans un cadre isolé peut figer
  // l'onglet.
  directives["frame-src"] = ["blob:"];
  if (clerk) {
    // Clerk : contrôle anti-robot en cadre, et web workers de son interface (blob).
    directives["frame-src"] = ["blob:", "https://challenges.cloudflare.com"];
    directives["worker-src"] = ["'self'", "blob:"];
  }
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/** Désactive les fonctionnalités du navigateur dont l'application n'a pas besoin. */
const PERMISSIONS_POLICY = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
].join(", ");

/** Deux ans, sous-domaines compris : n'a d'effet que sur https, donc inoffensif en `next dev` http. */
const HSTS = "max-age=63072000; includeSubDomains";

export function buildSecurityHeaders(options: SecurityHeadersOptions): Record<string, string> {
  return {
    "Content-Security-Policy": buildContentSecurityPolicy(options),
    "X-Content-Type-Options": "nosniff",
    // Une seule valeur : le contrôle anti-robot de Clerk (Turnstile) vérifie le domaine d'origine
    // (« no-referrer » casse l'inscription) ; aucun chemin n'est jamais envoyé à un tiers.
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": PERMISSIONS_POLICY,
    ...(options.production ? { "Strict-Transport-Security": HSTS } : {}),
  };
}

/** Options lues dans l'environnement d'exécution (pas au build : la clé Clerk peut n'arriver qu'au démarrage). */
export function securityOptionsFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): SecurityHeadersOptions {
  return {
    isDev: env.NODE_ENV === "development",
    production: env.NODE_ENV === "production",
    clerkPublishableKey: env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  };
}

/**
 * Pose les en-têtes sur une réponse (page, redirection ou API) et la renvoie. Si ses en-têtes sont
 * immuables (`Response.redirect()`, réponse issue de `fetch`), `set` lève : la réponse est alors
 * reconstruite avec les mêmes statut, corps et en-têtes, plus ceux de sécurité.
 */
export function applySecurityHeaders<T extends Response>(
  response: T,
  options: SecurityHeadersOptions,
): T {
  const security = Object.entries(buildSecurityHeaders(options));
  try {
    for (const [name, value] of security) response.headers.set(name, value);
    return response;
  } catch {
    const headers = new Headers(response.headers);
    for (const [name, value] of security) headers.set(name, value);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    }) as T;
  }
}
