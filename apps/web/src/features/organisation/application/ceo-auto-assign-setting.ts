/**
 * Réglage « Laisser le CEO confier directement » tel que le navigateur le connaît, lu à chaque
 * décision (la répartition par le CEO vit plus longtemps qu'un rendu : elle ne doit pas capturer
 * une ancienne valeur). Mis à jour à chaque changement de l'entreprise.
 */
export class CeoAutoAssignSetting {
  private value = false;

  enabled(): boolean {
    return this.value;
  }

  update(enabled: boolean): void {
    this.value = enabled;
  }
}
