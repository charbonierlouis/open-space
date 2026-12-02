/**
 * En-têtes de sécurité de l'app (branchés dans `next.config.ts`). Fonctions pures, testées à part.
 *
 * Choix : CSP statique via `headers()` plutôt que nonce via `proxy`. Un nonce impose le rendu
 * dynamique de toutes les pages et est incompatible avec `cacheComponents` / le prérendu partiel
 * utilisés ici (doc Next 16, « Content Security Policy »). La page reste donc statique.
 */

export interface SecurityHeadersOptions {
  /** Mode développement (`next dev`). */
  isDev: boolean;
  /**
   * Clé publique Clerk (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`) : quand elle est lisible, la CSP
   * s'ouvre à l'API frontale de Clerk et au contrôle anti-robot, et à rien d'autre.
   */
  clerkPublishableKey?: string;
}

export interface HeaderRule {
  source: string;
  headers: { key: string; value: string }[];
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
    "img-src": ["'self'", "data:", ...(clerk ? ["https://img.clerk.com"] : [])],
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
  if (clerk) {
    // Clerk : contrôle anti-robot en cadre, et web workers de son interface (blob).
    directives["frame-src"] = ["https://challenges.cloudflare.com"];
    directives["worker-src"] = ["'self'", "blob:"];
  }
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

export function buildSecurityHeaders(options: SecurityHeadersOptions): HeaderRule[] {
  return [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: buildContentSecurityPolicy(options) },
        { key: "X-Content-Type-Options", value: "nosniff" },
        // Avec Clerk, son contrôle anti-robot (Turnstile) vérifie le domaine d'origine : on envoie
        // l'origine seule aux tiers (jamais le chemin). Sans Clerk : aucun référent.
        {
          key: "Referrer-Policy",
          value: clerkFrontendApiHost(options.clerkPublishableKey)
            ? "strict-origin-when-cross-origin"
            : "no-referrer",
        },
      ],
    },
  ];
}
