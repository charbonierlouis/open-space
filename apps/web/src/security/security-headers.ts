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
}

export interface HeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}

export function buildContentSecurityPolicy({ isDev }: SecurityHeadersOptions): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'unsafe-inline' : Next injecte des scripts inline d'amorçage (flux RSC `self.__next_f`) dans
    // le HTML statique, impossibles à nonce-r sans rendu dynamique. Atténuation : aucune origine
    // externe, `object-src 'none'`, `connect-src` restreint (pas d'exfiltration vers Internet).
    // 'unsafe-eval' : uniquement en dev (React reconstruit les piles d'erreurs serveur avec eval).
    "script-src": ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : [])],
    // 'unsafe-inline' : Next et next/font injectent des balises <style> / attributs style inline.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:"],
    // Le bridge est local : WebSocket vers 127.0.0.1 / localhost sur n'importe quel port.
    "connect-src": ["'self'", "ws://127.0.0.1:*", "ws://localhost:*"],
    "frame-ancestors": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "object-src": ["'none'"],
  };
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
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    },
  ];
}
