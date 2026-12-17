import { SKILL_NAME_PATTERN } from "@open-space/shared/domain";

/**
 * Skills citées par `/<nom>` dans le texte d'une tâche (#209) : mention en début de ligne ou
 * précédée d'un espace, suivie d'une fin de ligne, d'un espace ou d'une ponctuation (jamais d'un
 * chemin `/a/b`). Seules les skills de `available` comptent ; ordre d'apparition, sans doublon.
 */
export function mentionedSkills(text: string, available: readonly string[]): string[] {
  const found: string[] = [];
  const mention = /(?:^|\s)\/([a-z0-9-]+)(?=$|[\s.,;:!?])/gm;
  for (const match of text.matchAll(mention)) {
    const name = match[1]!;
    if (SKILL_NAME_PATTERN.test(name) && available.includes(name) && !found.includes(name)) {
      found.push(name);
    }
  }
  return found;
}

/**
 * Consigne ajoutée au prompt système pour les skills citées : le SDK n'expanse pas une skill citée
 * en milieu de texte, l'agent doit l'appeler lui-même par l'outil `Skill`. `undefined` sans skill.
 */
export function skillTriggerNotice(names: readonly string[]): string | undefined {
  if (names.length === 0) return undefined;
  return names
    .map(
      (name) =>
        `L'utilisateur cite la skill /${name} : appelle l'outil Skill avec skill "${name}" avant de commencer.`,
    )
    .join("\n");
}

/** Préfixe d'un message qui commencerait par `/` (le SDK le prendrait pour une commande). */
const SLASH_GUARD_PREFIX = "Demande de l'utilisateur :\n";

/**
 * Le message envoyé au SDK ne commence jamais par `/` : le SDK développerait directement la skill
 * (ou une commande intégrée) sans passer par l'outil `Skill` ni par la garde (#209).
 */
export function neutralizeLeadingSlash(prompt: string): string {
  return prompt.trimStart().startsWith("/") ? `${SLASH_GUARD_PREFIX}${prompt}` : prompt;
}
