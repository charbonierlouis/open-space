import { clerkMiddleware } from "@clerk/nextjs/server";
import { createProxy, type WithClerk } from "@/app/auth/create-proxy";

/**
 * Proxy Next 16 (ex-middleware) : voir `createProxy`. Clerk n'est invoqué que si ses deux clés
 * sont configurées ; sans clés, `next build` et la CI n'en ont pas besoin.
 */
const withClerk: WithClerk = (handler) =>
  clerkMiddleware((auth, request) => handler(auth, request));

export const proxy = createProxy({ env: process.env, withClerk });

export const config = {
  matcher: [
    // Pages, hors fichiers statiques et internes de Next, sauf s'ils sont dans les paramètres de recherche.
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Toujours le proxy pour l'API : Clerk doit y être initialisé pour `auth()`.
    "/(api|trpc)(.*)",
  ],
};
