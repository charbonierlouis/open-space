import type { Metadata } from "next";
import { SIGN_IN_PATH, SIGN_UP_PATH } from "../auth/access-decision";
import { LandingPage } from "@/features/landing/ui/landing-page";
import { LANDING_METADATA } from "@/features/landing/ui/landing-content";

export const metadata: Metadata = {
  title: LANDING_METADATA.title,
  description: LANDING_METADATA.description,
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: LANDING_METADATA.siteName,
    title: LANDING_METADATA.title,
    description: LANDING_METADATA.description,
  },
  twitter: {
    card: "summary",
    title: LANDING_METADATA.title,
    description: LANDING_METADATA.description,
  },
};

/**
 * Landing page (#77), servie à `/` aux visiteurs sans session (réécriture du proxy) et à
 * `/bienvenue`. Aucune lecture de session ni de donnée : composants serveur uniquement, sans la scène 3D.
 */
export default function WelcomePage() {
  return <LandingPage signUpHref={SIGN_UP_PATH} signInHref={SIGN_IN_PATH} />;
}
