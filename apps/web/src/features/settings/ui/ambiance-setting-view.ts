/** Textes du réglage « Animations d'ambiance » (#245, maquette de #244). */
export const AMBIANCE_TEXT = {
  section: "Affichage",
  label: "Animations d'ambiance",
  help: "Les agents libres se lèvent parfois : café, discussion, étirement.",
  locked:
    "Désactivées : votre système demande de réduire les animations. Votre choix est conservé.",
  lockedBadge: "Imposé par le système",
} as const;

/** Explication lue avec l'interrupteur : l'effet du réglage, ou pourquoi il est imposé. */
export const ambianceDescription = (lockedBySystem: boolean): string =>
  lockedBySystem ? AMBIANCE_TEXT.locked : AMBIANCE_TEXT.help;
