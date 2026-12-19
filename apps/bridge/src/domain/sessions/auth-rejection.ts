// Authentification refusée (#216) : le compte lu sur l'ordinateur dit si des identifiants sont
// PRÉSENTS, pas s'ils sont valides. Après un échec `not_signed_in`, on retient le compte refusé :
// tant qu'il ne change pas (reconnexion) ou qu'aucune session n'a réussi, il est tenu pour
// déconnecté. L'empreinte ne garde que les champs de `AccountRow` (aucune donnée sensible).
import type { AccountRow } from "./claude-sign-in";

/** Empreinte stable d'un compte : mêmes champs, mêmes valeurs, quel que soit l'ordre. */
export function accountFingerprint(account: AccountRow): string {
  return JSON.stringify(
    Object.entries(account)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

/** Empreinte d'un compte qu'on n'a pas pu lire : ne correspond à aucun compte lisible. */
const UNREADABLE = "\u0000illisible";

export class AuthRejection {
  private rejected: string | undefined;

  /** Retient ce compte comme refusé. */
  remember(account: AccountRow): void {
    this.rejected = accountFingerprint(account);
  }

  /** Refus subi sans pouvoir lire le compte : levé dès qu'un compte lisible est observé. */
  rememberUnreadable(): void {
    this.rejected = UNREADABLE;
  }

  /** Une session a réussi : les identifiants sont valides. */
  forget(): void {
    this.rejected = undefined;
  }

  /**
   * Vrai si ce compte est celui dont l'authentification a été refusée. Un compte différent
   * (reconnexion) lève définitivement le refus : l'ancien compte ne redevient pas « refusé ».
   */
  rejects(account: AccountRow): boolean {
    if (this.rejected === undefined) return false;
    if (this.rejected === accountFingerprint(account)) return true;
    this.rejected = undefined;
    return false;
  }
}
