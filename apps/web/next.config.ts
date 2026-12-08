import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Le package partagé est consommé directement en TypeScript.
  transpilePackages: ["@open-space/shared"],
  // Identifiant du déploiement (#155) : Next le pose sur <html data-dpl-id> ; `/api/version` renvoie
  // celui du déploiement en ligne, pour proposer de recharger un onglet resté ouvert. Absent en dev.
  deploymentId: process.env.VERCEL_DEPLOYMENT_ID ?? process.env.NEXT_DEPLOYMENT_ID,
  cacheComponents: true,
  partialPrefetching: true,
  // En-têtes de sécurité (CSP…) : posés par `src/proxy.ts` à l'exécution, pas ici (voir security-headers.ts).
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
