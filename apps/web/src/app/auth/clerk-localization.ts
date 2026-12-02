import { frFR } from "@clerk/localizations";

/** Traduction française de Clerk, avec les mots d'Open Space sur la carte de connexion. */
export const openSpaceLocalization: typeof frFR = {
  ...frFR,
  signIn: {
    ...frFR.signIn,
    start: {
      ...frFR.signIn?.start,
      title: "Bienvenue dans Open Space",
      actionText: "Pas encore de compte ?",
      actionLink: "Créer mon entreprise",
    },
  },
};
