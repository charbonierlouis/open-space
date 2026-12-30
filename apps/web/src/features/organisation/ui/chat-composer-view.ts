// Ce que montre un champ de saisie de discussion (CEO ou agent).

export interface ChatComposerView {
  readonly disabled: boolean;
  readonly canSend: boolean;
  readonly overLimit: boolean;
  readonly placeholder: string;
  readonly counter: string | null;
}

/** Le compteur n'apparaît qu'à l'approche de la limite. */
const COUNTER_FROM = 1_800;

/** Affiché seulement à l'approche de la borne. */
export function characterCounter(length: number, max: number): string | null {
  if (length < COUNTER_FROM) return null;
  const remaining = max - length;
  return remaining < 0
    ? `${-remaining} ${-remaining === 1 ? "caractère" : "caractères"} en trop`
    : `${remaining} ${remaining === 1 ? "caractère restant" : "caractères restants"}`;
}
