import type { AuthMode } from "./auth-mode";

export const SIGN_IN_PATH = "/connexion";
export const SIGN_UP_PATH = "/inscription";
/**
 * Page de liaison automatique (#80) : publique dans tous les modes. Une redirection 307 sans
 * fragment dans `Location` reporterait le fragment (le code de lien) sur la cible : aucune
 * redirection serveur ne doit toucher cette route.
 */
export const LINK_PATH = "/relier";
/**
 * Landing page (#77) : publique dans tous les modes (elle ne lit aucune donnée). Pour un visiteur
 * sans session, `/` y est réécrite (URL inchangée) ; l'application reste sur `/`.
 */
export const WELCOME_PATH = "/bienvenue";
/** Où arrive un nouvel inscrit : l'écran de téléchargement de l'application de bureau (#82). */
export const AFTER_SIGN_UP_PATH = LINK_PATH;
/** Redirections de `ClerkProvider` : connexion vers l'application, inscription vers le téléchargement. */
export const CLERK_REDIRECTS = {
  signInFallbackRedirectUrl: "/",
  signUpFallbackRedirectUrl: AFTER_SIGN_UP_PATH,
} as const;

export type AccessDecision =
  | { readonly kind: "allow" }
  | { readonly kind: "redirect"; readonly to: string }
  | { readonly kind: "rewrite"; readonly to: string };

const ALLOW: AccessDecision = { kind: "allow" };
const rewriteTo = (to: string): AccessDecision => ({ kind: "rewrite", to });
const redirectTo = (to: string): AccessDecision => ({ kind: "redirect", to });

const isUnder = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

/**
 * Qui voit quelle page (fonction pure, appliquée par le proxy). Les routes `/api/*` ne sont
 * jamais redirigées : elles répondent elles-mêmes 401 en JSON, le proxy ne fait qu'initialiser
 * Clerk pour que `auth()` y fonctionne.
 */
export function decideAccess(input: {
  mode: AuthMode;
  pathname: string;
  signedIn: boolean;
}): AccessDecision {
  const { mode, pathname, signedIn } = input;
  if (
    isUnder(pathname, "/api") ||
    isUnder(pathname, LINK_PATH) ||
    isUnder(pathname, WELCOME_PATH)
  ) {
    return ALLOW;
  }
  const signInPage = isUnder(pathname, SIGN_IN_PATH);
  const signUpPage = isUnder(pathname, SIGN_UP_PATH);
  switch (mode) {
    case "dev-user":
      // Pas de compte à créer ni de session à ouvrir : tout est déjà ouvert.
      return signInPage || signUpPage ? redirectTo("/") : ALLOW;
    case "unconfigured":
      // Aucune donnée : toute page mène à « Configurez Clerk » (servie par la page de connexion).
      return signInPage ? ALLOW : redirectTo(SIGN_IN_PATH);
    case "clerk":
      if (signedIn || signInPage || signUpPage) return ALLOW;
      // Visiteur à la racine : la landing page, à la même adresse ; ailleurs, la connexion.
      return pathname === "/" ? rewriteTo(WELCOME_PATH) : redirectTo(SIGN_IN_PATH);
  }
}
