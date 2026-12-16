import {
  SKILL_LEVELS,
  isSkillLevel,
  isSkillName,
  type SkillLevel,
  type SkillLevels,
} from "@open-space/shared/domain";
import { LEVEL_NAMES } from "../domain/tool-policy";

// Modèle de vue des skills réglées d'un agent (#209) : la fiche ne liste que les skills qui ont un
// niveau enregistré (les skills dépendent du dossier de la tâche, pas de l'agent) ; une skill sans
// réglage est demandée. Pur, sans React.

export interface SkillChoiceOption {
  readonly value: SkillLevel;
  readonly label: string;
}

export interface SkillRow {
  readonly name: string;
  readonly level: SkillLevel;
}

/** Niveaux proposés pour chaque skill : Jamais / Vous demande avant / Automatique. */
export const skillChoiceOptions = (): SkillChoiceOption[] =>
  SKILL_LEVELS.map((level) => ({ value: level, label: LEVEL_NAMES[level] }));

const entriesOf = (levels: SkillLevels | undefined): [string, SkillLevel][] =>
  Object.entries(levels ?? {}).filter((entry): entry is [string, SkillLevel] =>
    isSkillLevel(entry[1]),
  );

/** Une ligne par skill réglée, triée par nom. */
export const skillRows = (draft: SkillLevels): SkillRow[] =>
  entriesOf(draft)
    .map(([name, level]) => ({ name, level }))
    .sort((a, b) => a.name.localeCompare(b.name));

/** Règle une skill. */
export const withSkillLevel = (
  draft: SkillLevels,
  name: string,
  level: SkillLevel,
): SkillLevels => ({
  ...draft,
  [name]: level,
});

/** Retire le réglage d'une skill (elle sera de nouveau demandée). */
export const withoutSkill = (draft: SkillLevels, name: string): SkillLevels =>
  Object.fromEntries(Object.entries(draft).filter(([key]) => key !== name));

/** Où mettre le focus après un retrait : « Retirer » d'une ligne, ou « Enregistrer » (stable) s'il ne reste rien. */
export type SkillRemovalFocus = { kind: "remove-button"; name: string } | { kind: "save" };

/** Cible du focus : la ligne suivante, sinon la précédente, sinon « Enregistrer ». */
export function focusAfterSkillRemoval(
  rows: readonly { name: string }[],
  removed: string,
): SkillRemovalFocus {
  const index = rows.findIndex((row) => row.name === removed);
  const target = rows[index + 1] ?? rows[index - 1];
  return target && index >= 0 ? { kind: "remove-button", name: target.name } : { kind: "save" };
}

/** Annonce (région aria-live) du retrait d'un réglage. */
export const skillRemovedMessage = (name: string): string => `Réglage de la skill ${name} retiré`;

/** Annonce aria-live numérotée : le numéro change à chaque annonce, même à texte identique. */
export interface Announcement {
  readonly message: string;
  readonly count: number;
}

export const nextAnnouncement = (previous: Announcement | null, message: string): Announcement => ({
  message,
  count: (previous?.count ?? 0) + 1,
});

/** Le brouillon diffère-t-il des niveaux enregistrés ? */
export function isSkillsDirty(saved: SkillLevels | undefined, draft: SkillLevels): boolean {
  const before = entriesOf(saved);
  const after = new Map(entriesOf(draft));
  return before.length !== after.size || before.some(([name, level]) => after.get(name) !== level);
}

/** Ce qu'« Enregistrer » envoie : les niveaux valides du brouillon (`{}` : plus aucun réglage). */
export function skillLevelsToSave(draft: SkillLevels): SkillLevels {
  return Object.fromEntries(entriesOf(draft).filter(([name]) => isSkillName(name)));
}

/**
 * L'agent a été relu : une skill que l'utilisateur n'a pas touchée (égale à `base`) prend la valeur
 * relue (ou disparaît) ; une skill touchée garde la saisie.
 */
export function rebaseSkillLevels(
  base: SkillLevels | undefined,
  draft: SkillLevels,
  fresh: SkillLevels | undefined,
): SkillLevels {
  const names = new Set([
    ...entriesOf(base).map(([name]) => name),
    ...entriesOf(draft).map(([name]) => name),
    ...entriesOf(fresh).map(([name]) => name),
  ]);
  const levelOf = (levels: SkillLevels | undefined, name: string) =>
    new Map(entriesOf(levels)).get(name);
  const result: Record<string, SkillLevel> = {};
  for (const name of names) {
    const untouched = levelOf(draft, name) === levelOf(base, name);
    const level = untouched ? levelOf(fresh, name) : levelOf(draft, name);
    if (level !== undefined) result[name] = level;
  }
  return result;
}
