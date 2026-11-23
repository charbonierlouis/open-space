import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Le package partagé est consommé directement en TypeScript.
  transpilePackages: ["@open-space/shared"],
  cacheComponents: true,
  partialPrefetching: true,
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
