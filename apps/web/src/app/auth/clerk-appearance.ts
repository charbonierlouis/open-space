import type { ClerkProvider } from "@clerk/nextjs";
import type { ComponentProps } from "react";

/** Aux couleurs d'Open Space : indigo #4F46E5, Plus Jakarta Sans, coins de 24 px sur la carte. */
export const clerkAppearance: NonNullable<ComponentProps<typeof ClerkProvider>["appearance"]> = {
  variables: {
    colorPrimary: "#4F46E5",
    colorForeground: "#1C1B22",
    colorMutedForeground: "#5B5A66",
    fontFamily: "var(--font-jakarta), system-ui, sans-serif",
    borderRadius: "0.75rem",
  },
  elements: {
    rootBox: { width: "100%" },
    card: { width: "100%", borderRadius: "24px", boxShadow: "0 24px 64px rgba(28,27,34,0.35)" },
  },
};
