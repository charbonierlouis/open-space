import type { Office } from "@open-space/shared";

/**
 * Bureau affiché tant qu'aucune configuration n'est stockée (le stockage arrive avec les issues
 * `[Data]`) : la scène calcule sa disposition à partir de `Office.seats`, comme elle le fera avec
 * le vrai bureau.
 */
export const DEFAULT_OFFICE: Office = {
  id: "default-office",
  name: "Open space",
  workingDirectory: "",
  seats: 6,
};
