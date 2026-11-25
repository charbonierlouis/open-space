import { MAX_WORKSTATIONS } from "./office-layout";

/**
 * Capacité affichée tant qu'aucun bureau n'est stocké (le stockage arrive avec les issues
 * `[Data]`) : la scène calcule sa disposition à partir de `Office.seats`, comme elle le fera avec
 * le vrai bureau.
 */
export const DEFAULT_SEATS = MAX_WORKSTATIONS;
