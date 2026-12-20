import type { ImportOutcome } from "./import-installed-tools";

export interface ImportResultRow {
  readonly entryId: string;
  readonly name: string;
  readonly status: "added" | "failed";
  readonly text: string;
}

export interface ImportResultView {
  readonly summary: string;
  readonly rows: readonly ImportResultRow[];
  /** Au moins un refus : le résultat est partiel. */
  readonly partial: boolean;
  /** Ajouter n'est pas relier : la confirmation locale reste à faire. */
  readonly linkNotice: string | null;
}

const LINK_NOTICE =
  "Les plugins importés restent « À relier » : la confirmation locale reste nécessaire sur votre ordinateur.";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Résultat de l'import des plugins affiché par entrée : ajout ou refus. */
export function importResultView(outcome: ImportOutcome): ImportResultView {
  const rows: ImportResultRow[] = [
    ...outcome.added.map(({ entryId, tool }): ImportResultRow => ({
      entryId,
      name: tool.name,
      status: "added",
      text: "Ajouté",
    })),
    ...outcome.failed.map(({ entryId, name, message }): ImportResultRow => ({
      entryId,
      name,
      status: "failed",
      text: `Non ajouté : ${message}`,
    })),
  ];
  const parts = [
    outcome.added.length > 0
      ? plural(outcome.added.length, "outil ajouté", "outils ajoutés")
      : null,
    outcome.failed.length > 0 ? plural(outcome.failed.length, "non ajouté", "non ajoutés") : null,
  ].filter((part): part is string => part !== null);
  return {
    summary: parts.join(", ") || "Aucun outil ajouté",
    rows,
    partial: outcome.failed.length > 0,
    linkNotice: outcome.added.length > 0 ? LINK_NOTICE : null,
  };
}
