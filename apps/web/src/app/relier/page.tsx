import type { Metadata } from "next";
import { LinkComputer } from "@/features/bridge-connection/ui/link-computer";

export const metadata: Metadata = {
  title: "Relier mon ordinateur · Open Space",
  robots: { index: false },
};

/**
 * Liaison automatique depuis l'application de bureau (#80) : `/relier#code=…&port=…`. Le fragment
 * n'est jamais envoyé au serveur ; il n'est lu que côté client, puis effacé de l'URL. Aucun script
 * d'analyse ici, et aucune redirection serveur (voir `access-decision`).
 */
export default function RelierPage() {
  return (
    <div className="theme-nuit flex flex-1 flex-col">
      <LinkComputer />
    </div>
  );
}
