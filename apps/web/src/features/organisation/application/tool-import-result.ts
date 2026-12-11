import type { ToolSecretsOutcome } from "@open-space/shared/domain";
import type { ImportOutcome } from "./import-installed-tools";
import type { SecretsIssue } from "./tool-import-flow";
import type { SecretsStoreResult } from "./tool-discovery-bridge";

/** Réponse du bridge au rangement des secrets, rattachée à sa demande. */
export interface SecretsReply {
  readonly requestId: string;
  readonly results: readonly SecretsStoreResult[];
}

export interface ImportResultRow {
  readonly entryId: string;
  readonly name: string;
  readonly status: "added" | "failed";
  readonly text: string;
  /** Issue du rangement des secrets pour cette entrée. */
  readonly detail: string | null;
}

export interface ImportResultView {
  readonly summary: string;
  readonly rows: readonly ImportResultRow[];
  /** Au moins un refus : le résultat est partiel. */
  readonly partial: boolean;
  /** Le bridge n'a pas encore répondu pour les secrets. */
  readonly secretsPending: boolean;
  /** Ranger n'est pas relier : la confirmation locale reste à faire. */
  readonly linkNotice: string | null;
}

const OUTCOME_TEXT: Record<ToolSecretsOutcome, string> = {
  stored: "Secrets rangés dans le coffre local : confirmez la liaison sur votre ordinateur",
  no_secrets: "Aucun secret à ranger",
  unknown_entry: "Secrets non rangés : relancez l'import (le bridge ne connaît plus cette entrée)",
  expired: "Secrets non rangés : la liste a expiré, relancez l'import",
  source_changed: "Secrets non rangés : la configuration de Claude a changé depuis la liste",
  not_importable: "Secrets non rangés : entrée non importable",
  invalid_tool_id: "Secrets non rangés : identifiant de l'outil invalide",
  failed: "Rangement impossible : le coffre local n'a pas pu les enregistrer",
};

const ISSUE_TEXT: Record<SecretsIssue, string> = {
  lost: "Réponse perdue : relancez l'import",
  refused: "Rangement refusé par le bridge : relancez l'import",
};

const PENDING = "Rangement des secrets en cours…";
const NOT_SENT =
  "Les secrets n'ont pas pu être rangés : l'ordinateur ne répond pas. Ils restent dans la configuration de Claude.";
const LINK_NOTICE =
  "Les outils importés restent « À relier » tant que leur identifiant manque sur cet ordinateur : la confirmation locale reste nécessaire, ranger n'est pas relier.";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Résultat de l'import affiché par entrée : ajout ou refus, puis issue du rangement des secrets. */
export function importResultView(
  outcome: ImportOutcome,
  reply: SecretsReply | null,
  issue: SecretsIssue | null = null,
): ImportResultView {
  const { secrets } = outcome;
  const awaited = secrets.requestId !== null && secrets.sent;
  const answer = awaited && reply?.requestId === secrets.requestId ? reply : null;

  const rows: ImportResultRow[] = [
    ...outcome.added.map(({ entryId, tool, keptSecrets }): ImportResultRow => {
      const result = answer?.results.find((r) => r.entryId === entryId);
      // Une entrée dont le rangement n'a pas été demandé (`keptSecrets: false`) n'a rien à signaler.
      const asked = secrets.requestId !== null && keptSecrets !== false;
      let detail: string | null = null;
      if (result) detail = OUTCOME_TEXT[result.outcome];
      else if (asked && !secrets.sent) detail = NOT_SENT;
      else if (asked && issue !== null) detail = ISSUE_TEXT[issue];
      else if (asked && answer === null) detail = PENDING;
      return { entryId, name: tool.name, status: "added", text: "Ajouté", detail };
    }),
    ...outcome.failed.map(({ entryId, name, message }): ImportResultRow => ({
      entryId,
      name,
      status: "failed",
      text: `Non ajouté : ${message}`,
      detail: null,
    })),
  ];

  const parts = [
    outcome.added.length > 0
      ? `${plural(outcome.added.length, "outil ajouté", "outils ajoutés")}`
      : null,
    outcome.failed.length > 0
      ? `${outcome.failed.length} non ajouté${outcome.failed.length > 1 ? "s" : ""}`
      : null,
  ].filter((part): part is string => part !== null);
  return {
    summary: parts.join(", ") || "Aucun outil ajouté",
    rows,
    partial: outcome.failed.length > 0,
    secretsPending: awaited && answer === null && issue === null,
    linkNotice: outcome.added.length > 0 ? LINK_NOTICE : null,
  };
}
