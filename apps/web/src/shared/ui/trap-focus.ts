import type { KeyboardEvent } from "react";
import { isTabStop, wrapFocusIndex, type FocusPosition } from "./focus-wrap";

// Candidats ; `isTabStop` écarte ensuite les contrôles désactivés (aussi par un fieldset), les
// `tabindex="-1"` natifs et les éléments invisibles.
const FOCUSABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

/** Position du focus par rapport aux éléments focalisables de la fenêtre (lecture du DOM). */
function focusPosition(
  dialog: HTMLElement,
  items: readonly HTMLElement[],
  active: Element | null,
): FocusPosition {
  if (!(active instanceof HTMLElement) || !dialog.contains(active) || active === dialog) {
    return { kind: "outside" };
  }
  const index = items.indexOf(active);
  if (index >= 0) return { kind: "item", index };
  // Élément hors liste : combien d'éléments focalisables le précèdent dans le document ?
  const before = items.filter((el) =>
    Boolean(el.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING),
  ).length;
  return { kind: "between", before };
}

/**
 * Piège le focus dans une fenêtre modale : Tab / Maj+Tab bouclent sur ses éléments focalisables
 * (ne dépend pas de la gestion native du navigateur). À brancher sur `onKeyDown` du `<dialog>`.
 */
export function trapTabKey(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== "Tab") return;
  const dialog = event.currentTarget;
  const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) =>
    isTabStop({
      disabled: el.matches(":disabled"),
      tabindex: el.getAttribute("tabindex"),
      visible: el.offsetParent !== null,
      active: el === document.activeElement,
    }),
  );
  const target = wrapFocusIndex({
    count: items.length,
    backwards: event.shiftKey,
    position: focusPosition(dialog, items, document.activeElement),
  });
  if (target === null) return;
  event.preventDefault();
  items[target]?.focus();
}
