/**
 * Shared kernel — skills de l'espace de travail (#209, protocole v22) : nom d'une skill, lecture de
 * l'entrée de l'outil `Skill` du SDK et niveau d'une skill pour un agent. Règles pures, sans
 * dépendance, appliquées à l'identique par le site (offre de « Toujours autoriser », fiche de
 * l'agent, validation des corps de requête) et par le bridge (validation de `task.assign`, garde).
 * La découverte des skills sur le disque est locale au bridge (contexte Workspace) ; voir
 * docs/architecture.md.
 */

/** Nom de l'outil intégré du SDK qui charge une skill (entrée `{ skill, args? }`). */
export const SKILL_TOOL_NAME = "Skill";

/**
 * Forme d'un nom de skill : nom du dossier `.claude/skills/<nom>/` (et de la skill dans la
 * session), en kebab-case minuscule (lettres, chiffres, tirets isolés, ni en tête ni en fin), comme
 * le format des Agent Skills. Exclut `.`, `..`, séparateurs, `:` (qualification par un plugin),
 * espaces et caractères de contrôle : un nom valide est toujours un segment de chemin sûr. Sans
 * drapeau `g` / `y` : `test` est sans état.
 */
export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Longueur maximale d'un nom de skill (en `String.length`). */
export const MAX_SKILL_NAME_LENGTH = 64;

/**
 * Nom du plugin local synthétique par lequel le bridge fournit les skills de l'espace de travail à
 * une session (option `plugins` du SDK, sans `settingSources`). Dans la session, une skill s'appelle
 * `<nom>` ou, qualifiée, `open-space-workspace:<nom>` ; `skillNameOfToolInput` accepte les deux.
 */
export const WORKSPACE_SKILLS_PLUGIN_NAME = "open-space-workspace";

/** Garde d'une valeur NON fiable : est-ce un nom de skill valide ? */
export function isSkillName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_SKILL_NAME_LENGTH &&
    SKILL_NAME_PATTERN.test(value)
  );
}

/**
 * Nom de la skill désignée par l'entrée NON fiable d'un appel de l'outil `Skill` (`input.skill`,
 * propriété propre) : le nom nu, après retrait d'une éventuelle barre oblique de commande en tête
 * puis de la qualification `WORKSPACE_SKILLS_PLUGIN_NAME:`. `undefined` si l'entrée n'est pas un
 * objet, si `skill` manque ou n'est pas une chaîne, si le nom est qualifié par un autre plugin ou
 * s'il n'est pas un nom de skill valide (`isSkillName`).
 */
export function skillNameOfToolInput(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  if (!Object.prototype.hasOwnProperty.call(input, "skill")) return undefined;
  const raw: unknown = (input as { readonly skill?: unknown }).skill;
  if (typeof raw !== "string") return undefined;
  const command = raw.startsWith("/") ? raw.slice(1) : raw;
  const prefix = `${WORKSPACE_SKILLS_PLUGIN_NAME}:`;
  const name = command.startsWith(prefix) ? command.slice(prefix.length) : command;
  return isSkillName(name) ? name : undefined;
}

/**
 * Niveau d'une skill pour un agent (#209) : réglé sur la fiche de l'agent, une ligne par skill
 * réglée. Même vocabulaire que les capacités de la fiche (« Jamais », « Demander », « Automatique ») :
 *  - `never` : chaque appel de `Skill` pour cette skill est refusé sans demande
 *    (`SKILL_NEVER_MESSAGE` renvoyé à l'agent) ;
 *  - `ask` : chaque appel est soumis à l'utilisateur (défaut, sans réglage) ;
 *  - `auto` : chaque appel est exécuté sans demande.
 * Ne vaut que pour le chargement de la skill : les outils que l'agent appelle ensuite passent par la
 * garde comme les autres.
 */
export type SkillLevel = "never" | "ask" | "auto";

/** Liste ordonnée des niveaux d'une skill (ordre d'affichage de la fiche). */
export const SKILL_LEVELS = ["never", "ask", "auto"] as const satisfies readonly SkillLevel[];

/**
 * Niveaux par skill d'un agent (#209) : nom de skill (`isSkillName`) → niveau. Une skill absente est
 * demandée ; `{}` = toutes demandées. Toujours lu par `skillLevelOf`.
 */
export type SkillLevels = { readonly [skill: string]: SkillLevel | undefined };

/**
 * Au plus `MAX_SKILL_LEVELS` niveaux par agent. Le web les respecte, le bridge les vérifie à la
 * réception de `task.assign` (avec les noms et les valeurs).
 */
export const MAX_SKILL_LEVELS = 64;

/**
 * Message renvoyé à l'agent quand il appelle une skill réglée sur « Jamais » (#209) : refus du
 * bridge, sans `permission.request`. Constante sans gabarit (aucun nom de skill).
 */
export const SKILL_NEVER_MESSAGE: string =
  "Cette skill n'est pas permise à cet agent : son accès est réglé sur « Jamais ». Ne la redemande pas ; poursuis sans elle, ou termine en expliquant ce qui te manque.";

/** Garde d'une valeur NON fiable (message reçu, corps de requête, base) : est-ce un niveau connu ? */
export function isSkillLevel(value: unknown): value is SkillLevel {
  return (SKILL_LEVELS as readonly unknown[]).includes(value);
}

/**
 * Niveau appliqué à un appel de la skill `skill` : le niveau réglé, sinon `ask`. Propriétés propres
 * seulement ; une clé qui n'est pas un nom de skill valide ou une valeur inconnue valent absence de
 * réglage.
 */
export function skillLevelOf(levels: SkillLevels | undefined, skill: string): SkillLevel {
  if (
    levels === undefined ||
    !isSkillName(skill) ||
    !Object.prototype.hasOwnProperty.call(levels, skill)
  ) {
    return "ask";
  }
  const level = levels[skill];
  return isSkillLevel(level) ? level : "ask";
}
