import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./src/security/security-headers";

const nextConfig: NextConfig = {
  // Le package partagé est consommé directement en TypeScript.
  transpilePackages: ["@open-space/shared"],
  cacheComponents: true,
  partialPrefetching: true,
  headers: async () =>
    buildSecurityHeaders({
      isDev: process.env.NODE_ENV === "development",
      clerkPublishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    }),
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
