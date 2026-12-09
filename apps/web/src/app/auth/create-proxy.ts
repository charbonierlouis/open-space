import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { decideAccess } from "./access-decision";
import { applySecurityHeaders, securityOptionsFromEnv } from "@/security/security-headers";
import { chooseAuthMode } from "./auth-mode";

/** Session lue par le gestionnaire : seul l'identifiant de l'utilisateur compte ici. */
export type ClerkAuth = () => Promise<{ userId: string | null }>;

export type ProxyHandler = (
  auth: ClerkAuth,
  request: NextRequest,
) => Response | undefined | Promise<Response | undefined>;

/** Ce que renvoie un proxy Next : une réponse, ou rien (la requête continue). */
type MiddlewareResult = Response | null | undefined | void;

/** Enveloppe Clerk (`clerkMiddleware`) : initialise la session pour `auth()` puis appelle le gestionnaire. */
export type WithClerk = (
  handler: ProxyHandler,
) => (request: NextRequest, event: NextFetchEvent) => MiddlewareResult | Promise<MiddlewareResult>;

/**
 * Proxy de l'application (Next 16 : l'ancien middleware). Le mode est relu à chaque requête :
 * - Clerk : `clerkMiddleware` initialise la session de toutes les requêtes ; une page sans session
 *   redirige vers la connexion (sauf `/`, réécrite vers la landing page), `/api/*` n'est jamais redirigée (401 JSON par le handler) ;
 * - sans Clerk : Clerk n'est jamais appelé (aucune clé requise), `decideAccess` seul décide.
 */
export function createProxy(deps: {
  env: Readonly<Record<string, string | undefined>>;
  withClerk: WithClerk;
}) {
  const decide =
    (mode: ReturnType<typeof chooseAuthMode>): ProxyHandler =>
    async (auth, request) => {
      const { userId } = await auth();
      const decision = decideAccess({
        mode,
        pathname: request.nextUrl.pathname,
        signedIn: userId !== null,
      });
      switch (decision.kind) {
        case "redirect":
          return NextResponse.redirect(new URL(decision.to, request.url));
        case "rewrite": {
          // Même URL, deux contenus (landing ou application selon la session) : jamais de cache partagé.
          const target = request.nextUrl.clone();
          target.pathname = decision.to;
          const response = NextResponse.rewrite(target);
          response.headers.set("Cache-Control", "private, no-store");
          return response;
        }
        case "allow":
          return undefined;
      }
    };

  const route = async (request: NextRequest, event: NextFetchEvent): Promise<Response> => {
    const mode = chooseAuthMode(deps.env);
    if (mode === "clerk") {
      return (await deps.withClerk(decide(mode))(request, event)) ?? NextResponse.next();
    }
    const response = await decide(mode)(async () => ({ userId: null }), request);
    return response ?? NextResponse.next();
  };

  /** Chaque réponse (page, redirection, API) reçoit les en-têtes de sécurité, lus à l'exécution. */
  return async (request: NextRequest, event: NextFetchEvent): Promise<Response> =>
    applySecurityHeaders(await route(request, event), securityOptionsFromEnv(deps.env));
}
