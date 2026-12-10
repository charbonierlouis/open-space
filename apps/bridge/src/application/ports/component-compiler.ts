import type { ComponentLanguage } from "../../domain/workspace/component-compilation";

/** Source d'un composant à compiler ; `signal` : annulation (lecture remplacée, connexion fermée). */
export interface ComponentCompileInput {
  source: string;
  language: ComponentLanguage;
  signal: AbortSignal;
}

/**
 * Résultat d'une compilation. Les textes viennent d'un outil externe : le cas d'usage les assainit
 * (longueur, caractères de contrôle, chemins) avant de les envoyer.
 */
export type ComponentCompilation =
  | { ok: true; bundle: string }
  /** `module` : le spécificateur tel qu'écrit dans le composant. */
  | { ok: false; reason: "unsupported_import"; module: string }
  /** `message` : première erreur, « ligne L, colonne C : texte ». */
  | { ok: false; reason: "compile_error"; message: string };

/**
 * Compile un composant React en un script autonome (IIFE) : React et les bibliothèques admises
 * embarqués, CSS injecté, export par défaut monté. Aucune lecture hors de la source fournie, aucun
 * réseau. Une annulation (`signal`) ou une panne interne rejette la promesse.
 */
export interface ComponentCompiler {
  compile(input: ComponentCompileInput): Promise<ComponentCompilation>;
}
