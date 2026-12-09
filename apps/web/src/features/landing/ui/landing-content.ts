/**
 * Tous les textes de la landing page (#77), au même endroit pour être modifiés sans toucher au
 * balisage. Vocabulaire grand public : ni terme technique, ni marque tierce (seule la mention
 * sobre « Fonctionne avec Claude » est permise). Vérifié par `landing-content.test.ts`.
 */

/** Adresses des pages d'inscription et de connexion (mêmes valeurs que `SIGN_UP_PATH` / `SIGN_IN_PATH`, vérifié par test). */
export const SIGN_UP_HREF = "/inscription";
export const SIGN_IN_HREF = "/connexion";

/** Identifiants des sections : cibles des liens d'ancre de la navigation et du pied de page. */
export const SECTION_IDS = {
  content: "contenu",
  steps: "comment-ca-marche",
  features: "fonctionnalites",
  trust: "confiance",
  faq: "questions",
} as const;

export const LANDING_METADATA = {
  title: "Open Space : votre équipe d'agents IA, dans un open space",
  description:
    "Embauchez des agents IA, confiez-leur des tâches et suivez leur travail en direct dans un open space virtuel. Sans rien programmer.",
  siteName: "Open Space",
} as const;

export type NavLink = { readonly label: string; readonly href: string };

export const NAV_LINKS: readonly NavLink[] = [
  { label: "Comment ça marche", href: `#${SECTION_IDS.steps}` },
  { label: "Fonctionnalités", href: `#${SECTION_IDS.features}` },
  { label: "Questions", href: `#${SECTION_IDS.faq}` },
];

export const NAV_ACTIONS = {
  signIn: "Se connecter",
  signUp: "Commencer",
  menu: "Menu",
  skipToContent: "Aller au contenu",
} as const;

export const HERO = {
  badge: "Fonctionne avec Claude",
  title: "Votre équipe d'agents IA, dans un open space.",
  subtitle:
    "Embauchez des agents, confiez-leur vos tâches et regardez-les travailler dans votre étage. Vous gardez la main sur tout.",
  primaryCta: "Commencer gratuitement",
  secondaryCta: "Voir comment ça marche",
  secondaryHref: `#${SECTION_IDS.steps}`,
  illustrationCaption: "Aperçu d'un étage Open Space avec trois pièces et leurs agents.",
} as const;

export type Step = { readonly title: string; readonly text: string };

export const STEPS_SECTION = {
  title: "Comment ça marche",
  intro: "Trois étapes, quelques minutes.",
} as const;

export const STEPS: readonly Step[] = [
  {
    title: "Installez l'application",
    text: "Téléchargez l'application de bureau Open Space. Elle relie votre ordinateur toute seule, sans rien à configurer.",
  },
  {
    title: "Embauchez vos agents",
    text: "Choisissez des agents prêts à l'emploi dans la boutique, ou créez les vôtres. Ils prennent place dans votre étage.",
  },
  {
    title: "Confiez-leur des tâches",
    text: "Donnez une mission, suivez l'avancement en direct et validez ce qu'ils vous demandent avant d'aller plus loin.",
  },
];

export type Feature = { readonly title: string; readonly text: string };

export const FEATURES_SECTION = {
  title: "Tout pour faire travailler votre équipe",
  intro: "Une entreprise d'agents, de l'embauche au résultat.",
} as const;

export const FEATURES: readonly Feature[] = [
  {
    title: "Boutique d'agents",
    text: "Des agents prêts à l'emploi pour écrire, analyser ou développer. Vous pouvez aussi créer vos propres agents personnalisés.",
  },
  {
    title: "Workflows",
    text: "Enchaînez plusieurs agents dans un parcours en étapes, et relancez-le quand vous voulez.",
  },
  {
    title: "Autorisations",
    text: "Vous décidez ce que chaque agent a le droit de faire, et il vous demande avant toute action sensible.",
  },
  {
    title: "Suivi en direct",
    text: "Voyez qui travaille sur quoi, en temps réel, directement depuis votre étage.",
  },
  {
    title: "Tableau des tâches",
    text: "Toutes les missions au même endroit : à faire, en cours, terminées, avec leurs résultats.",
  },
  {
    title: "Un étage qui grandit",
    text: "Ajoutez des bureaux et des pièces au fil de vos besoins : votre entreprise prend de l'ampleur avec vous.",
  },
];

export type TrustPoint = { readonly title: string; readonly text: string };

export const TRUST_SECTION = {
  title: "Vous gardez le contrôle",
  intro: "Open Space est pensé pour que rien ne se passe dans votre dos.",
} as const;

export const TRUST_POINTS: readonly TrustPoint[] = [
  {
    title: "Vos fichiers restent chez vous",
    text: "Les agents travaillent sur votre ordinateur. Vos documents ne sont pas stockés chez nous.",
  },
  {
    title: "Rien n'est ouvert sur Internet",
    text: "L'assistant installé sur votre machine n'écoute que votre propre ordinateur, personne d'autre.",
  },
  {
    title: "Rien ne se fait sans votre accord",
    text: "Avant d'agir, vos agents vous demandent. Vous pouvez toujours refuser.",
  },
];

export type Question = { readonly question: string; readonly answer: string };

export const FAQ_SECTION = { title: "Questions fréquentes" } as const;

export const FAQ: readonly Question[] = [
  {
    question: "Faut-il savoir programmer ?",
    answer:
      "Non. Vous décrivez ce que vous voulez en français, comme à un collègue. Tout se fait avec des boutons et des fenêtres.",
  },
  {
    question: "Est-ce que c'est gratuit ?",
    answer:
      "Créer votre entreprise et commencer est gratuit. Les agents utilisent votre propre accès à Claude, selon l'offre que vous avez choisie chez lui.",
  },
  {
    question: "Mes fichiers sont-ils envoyés quelque part ?",
    answer:
      "Vos fichiers restent sur votre ordinateur. Seuls vos bureaux, vos agents et vos tâches sont enregistrés dans votre compte. Comme avec tout assistant, ce que vous demandez à un agent est traité par Claude.",
  },
  {
    question: "Sur quels ordinateurs ça fonctionne ?",
    answer:
      "L'application de bureau existe pour Mac, Windows et Linux. Vous pouvez ensuite retrouver votre entreprise depuis n'importe quel navigateur.",
  },
  {
    question: "Un agent peut-il agir sans me prévenir ?",
    answer:
      "Non. Les actions sensibles demandent votre accord, et vous choisissez ce que chaque agent a le droit de faire.",
  },
];

export const FINAL_CTA = {
  title: "Prêt à ouvrir votre open space ?",
  text: "Créez votre entreprise en quelques minutes et accueillez votre premier agent.",
  cta: "Commencer gratuitement",
} as const;

export const FOOTER = {
  brand: "Open Space",
  tagline: "Votre équipe d'agents IA, dans un open space.",
  navLabel: "Pied de page",
  legal: "© Open Space. Fonctionne avec Claude.",
} as const;

export const FOOTER_LINKS: readonly NavLink[] = [
  ...NAV_LINKS,
  { label: "Se connecter", href: SIGN_IN_HREF },
  { label: "Commencer", href: SIGN_UP_HREF },
];
