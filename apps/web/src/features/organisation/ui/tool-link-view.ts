import type { ToolLinkStatus } from "@open-space/shared/domain";
import type { ToolRef } from "../domain/tool";
import type { ToolLinkReport } from "../domain/tool-link";

// Modèle de vue de la liaison des outils (#117) : le statut affiché pour chaque connecteur ou plugin,
// et le bouton « Relier ». Relier n'est qu'une DEMANDE : l'utilisateur répond dans le terminal du
// bridge, où se saisit aussi la clé. Aucun champ de secret n'existe dans l'interface web.

export type ToolLinkTone = "ok" | "warning" | "error" | "neutral";

export interface ToolLinkAction {
  readonly label: string;
  /** Nom lu par un lecteur d'écran (le bouton nomme l'outil). */
  readonly accessibleLabel: string;
}

export interface ToolLinkView {
  readonly label: string;
  /** Phrase du bridge, ou `null`. */
  readonly detail: string | null;
  /** Texte complet, lu tel quel (« Invalide : Programme introuvable. »). */
  readonly text: string;
  readonly tone: ToolLinkTone;
  readonly linked: boolean;
  /** Demande de liaison proposée, ou `null`. */
  readonly action: ToolLinkAction | null;
}

interface StatusPresentation {
  readonly label: string;
  readonly tone: ToolLinkTone;
  /** Un bouton « Relier » est proposé. */
  readonly canLink: boolean;
}

const PRESENTATION: Readonly<Record<ToolLinkStatus, StatusPresentation>> = {
  linked: { label: "Relié", tone: "ok", canLink: false },
  unlinked: { label: "À relier", tone: "warning", canLink: true },
  awaiting_local_approval: {
    label: "Confirmez la demande sur votre ordinateur",
    tone: "warning",
    canLink: false,
  },
  connecting: {
    label: "Terminez la connexion dans votre navigateur",
    tone: "warning",
    canLink: false,
  },
  changed: { label: "Modifié : à relier de nouveau", tone: "warning", canLink: true },
  expired: { label: "Jeton expiré", tone: "error", canLink: true },
  unreachable: { label: "Injoignable", tone: "error", canLink: false },
  invalid: { label: "Invalide", tone: "error", canLink: false },
  unsupported: { label: "Bientôt disponible", tone: "neutral", canLink: false },
};

/** Début de la phrase du bridge quand aucune demande ne peut s'afficher dans un terminal. */
const BRIDGE_NEEDS_TERMINAL = "lancez le bridge dans un terminal";
const BRIDGE_OFFLINE = "Bridge non relié";
const CHECKING = "Vérification…";

const withDetail = (label: string, detail: string | null): string =>
  detail === null || detail === label ? label : `${label} : ${detail}`;

function plain(label: string, tone: ToolLinkTone): ToolLinkView {
  return { label, detail: null, text: label, tone, linked: false, action: null };
}

/** Statut d'un outil : sans liaison avec le bridge, ou tant que son état n'est pas connu, aucune action. */
export function toolLinkView(
  tool: Pick<ToolRef, "name">,
  input: { readonly bridgeLinked: boolean; readonly report: ToolLinkReport | undefined },
): ToolLinkView {
  if (!input.bridgeLinked) return plain(BRIDGE_OFFLINE, "neutral");
  const { report } = input;
  if (!report) return plain(CHECKING, "neutral");
  const presented = PRESENTATION[report.status];
  const { label, tone } = presented;
  const detail = report.message ?? null;
  // Le bridge n'a pas de terminal ouvert : l'utilisateur le lance, puis réessaie.
  const canLink =
    presented.canLink ||
    (report.status === "awaiting_local_approval" &&
      detail?.includes(BRIDGE_NEEDS_TERMINAL) === true);
  return {
    label,
    detail,
    text: withDetail(label, detail),
    tone,
    linked: report.status === "linked",
    action: canLink ? { label: "Relier", accessibleLabel: `Relier ${tool.name}` } : null,
  };
}

export interface UnavailableToolView {
  readonly toolId: string;
  readonly name: string;
  readonly text: string;
}

/** Outils qu'une tâche n'a pas pu utiliser : leur nom (ou identifiant si retiré) et la raison. */
export function unavailableToolsView(
  reports: readonly ToolLinkReport[],
  catalogue: readonly Pick<ToolRef, "id" | "name">[],
): UnavailableToolView[] {
  return reports.map((report) => {
    const { label } = PRESENTATION[report.status];
    return {
      toolId: report.toolId,
      name: catalogue.find((tool) => tool.id === report.toolId)?.name ?? report.toolId,
      text: withDetail(label, report.message ?? null),
    };
  });
}

/** Constats de toutes les tâches, prêts pour le tableau ; sans catalogue, l'identifiant sert de nom. */
export function unavailableToolsByTask(
  byTask: Readonly<Record<string, readonly ToolLinkReport[]>>,
  catalogue: readonly Pick<ToolRef, "id" | "name">[] = [],
): Record<string, UnavailableToolView[]> {
  return Object.fromEntries(
    Object.entries(byTask).map(([taskId, reports]) => [
      taskId,
      unavailableToolsView(reports, catalogue),
    ]),
  );
}
