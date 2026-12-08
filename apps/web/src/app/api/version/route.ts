import { connection } from "next/server";
import { siteVersionResponse } from "@/features/site-version/interface/http/compose-version";

/** Identifiant du déploiement en ligne, pour que les onglets anciens proposent de recharger (#155). */
export async function GET() {
  // Toujours calculée à la requête : un onglet ancien doit voir l'identifiant du déploiement en cours.
  await connection();
  return siteVersionResponse();
}
