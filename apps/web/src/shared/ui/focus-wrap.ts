/** Où est le focus par rapport aux éléments focalisables de la fenêtre. */
export type FocusPosition =
  /** Hors de la fenêtre (ou sur rien). */
  | { kind: "outside" }
  /** Sur l'élément `index` de la liste des éléments focalisables. */
  | { kind: "item"; index: number }
  /** Dans la fenêtre, sur un élément hors liste (message `tabIndex=-1`, texte cliqué) : `before` éléments de la liste le précèdent. */
  | { kind: "between"; before: number };

/**
 * Piège à focus d'une fenêtre : indice de l'élément à focaliser de force, ou `null` quand le
 * navigateur peut avancer seul. On ne force que pour sortir de la fenêtre (focus dehors, ou plus
 * rien après / avant l'élément actif) : sinon la navigation naturelle du navigateur est conservée.
 */
export function wrapFocusIndex(input: {
  count: number;
  backwards: boolean;
  position: FocusPosition;
}): number | null {
  const { count, backwards, position } = input;
  if (count === 0) return null;
  const first = 0;
  const last = count - 1;
  switch (position.kind) {
    case "outside":
      return backwards ? last : first;
    case "item":
      if (!backwards && position.index === last) return first;
      if (backwards && position.index === first) return last;
      return null;
    case "between":
      if (!backwards && position.before >= count) return first;
      if (backwards && position.before <= 0) return last;
      return null;
  }
}

/**
 * Un élément candidat est-il un arrêt de tabulation compté par le piège à focus ? Exclut les
 * contrôles désactivés (y compris par un `<fieldset disabled>`), ceux en `tabindex="-1"` (natifs
 * compris) et les éléments invisibles, sauf celui qui porte déjà le focus.
 */
export function isTabStop(el: {
  disabled: boolean;
  tabindex: string | null;
  visible: boolean;
  active: boolean;
}): boolean {
  if (el.disabled || el.tabindex === "-1") return false;
  return el.visible || el.active;
}
