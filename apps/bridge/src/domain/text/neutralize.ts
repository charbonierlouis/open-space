/* eslint-disable no-control-regex -- les expressions ciblent précisément les caractères de contrôle */

/**
 * Caractères de contrôle (C0, DEL, C1, dont les retours à la ligne), de direction bidirectionnelle,
 * invisibles et séparateurs de ligne : ils permettraient de masquer ou d'inverser le texte du modèle
 * affiché à l'utilisateur.
 */
const CONTROL_OR_BIDI =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;

/** Idem, sauf le saut de ligne `\n` (texte multiligne). */
const CONTROL_OR_BIDI_EXCEPT_NEWLINE =
  /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;

const marker = (char: string): string =>
  `[U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}]`;

/**
 * Remplace les caractères de contrôle et de direction par un marqueur visible `[U+XXXX]`.
 * `keepNewlines` : conserve `\n` (les autres, `\r` seul compris, restent neutralisés).
 */
export function neutralizeControlCharacters(
  text: string,
  options: { keepNewlines?: boolean } = {},
): string {
  return text.replace(
    options.keepNewlines ? CONTROL_OR_BIDI_EXCEPT_NEWLINE : CONTROL_OR_BIDI,
    marker,
  );
}
