import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Le package partagé est consommé directement en TypeScript.
  transpilePackages: ["@open-space/shared"],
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
