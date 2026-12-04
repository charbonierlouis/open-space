/**
 * Faits sur l'élément visé par une action, établis dans la page AU MOMENT d'agir. L'arbre
 * d'accessibilité ne suffit pas : un champ de mot de passe y apparaît comme un simple « textbox ».
 * Valeurs issues de la page : non fiables, jamais affichées sans neutralisation.
 */
export interface ElementFacts {
  /** Balise en minuscules (`input`, `button`, `a`…). */
  tag: string;
  /** Propriété `type` (`input`, `button`) en minuscules : `password`, `submit`, `file`… */
  type?: string;
  /** Attribut `autocomplete` (`current-password`, `new-password`…). */
  autocomplete?: string;
  /** L'élément appartient à un formulaire (`form` associé). */
  inForm: boolean;
  /** Lien portant l'attribut `download`. */
  download: boolean;
  /** Adresse absolue du lien (`href` résolu). */
  href?: string;
  /** Rôle ARIA (explicite ou implicite). */
  role?: string;
  /** Nom accessible. */
  name?: string;
}

/** Les deux relevés décrivent-ils le même élément, dans le même état ? (revérification après accord) */
export function sameFacts(a: ElementFacts, b: ElementFacts): boolean {
  return (
    a.tag === b.tag &&
    a.type === b.type &&
    a.autocomplete === b.autocomplete &&
    a.inForm === b.inForm &&
    a.download === b.download &&
    a.href === b.href &&
    a.role === b.role &&
    a.name === b.name
  );
}
