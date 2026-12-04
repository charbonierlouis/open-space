import { neutralizeControlCharacters } from "../text/neutralize";
import type { LinkPrompt } from "../tools/link-prompt";

export interface BrowserInstallRequest {
  /** Origine (déjà vérifiée) de la page qui demande. */
  origin: string;
  /** Dossier où Chromium sera installé. */
  directory: string;
}

const safe = (text: string): string => neutralizeControlCharacters(text);

/** Demande, affichée dans le terminal, de télécharger Chromium (≈ 150 Mo) : refus par défaut. */
export function describeBrowserInstall(input: BrowserInstallRequest): LinkPrompt {
  return {
    title: "Demande de téléchargement du navigateur des agents",
    lines: [
      `  Origine : ${safe(input.origin)}`,
      "  Aucun navigateur utilisable n'a été trouvé sur cet ordinateur.",
      "  Chromium (environ 150 Mo) sera téléchargé par playwright-core, sans shell.",
      `  Dossier : ${safe(input.directory)}`,
    ],
    warnings: [
      "Le navigateur des agents est isolé : ni votre profil, ni vos cookies, ni vos mots de passe ; il utilise votre connexion Internet.",
    ],
    collects: "none",
    question: "Télécharger Chromium (150 Mo environ) ? (oui/non, non par défaut) : ",
  };
}
