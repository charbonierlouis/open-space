import type { Office } from "../domain/office";

/** Badge du bureau du CEO (#89) : il remplace « Personnaliser », « Embaucher » et « Supprimer ». */
export const CEO_OFFICE_BADGE = "Bureau du CEO · ne se modifie pas";

/** Le badge à afficher dans le panneau du bureau ; `null` pour un bureau standard. */
export function officeBadge(office: Pick<Office, "kind">): string | null {
  return office.kind === "ceo" ? CEO_OFFICE_BADGE : null;
}
