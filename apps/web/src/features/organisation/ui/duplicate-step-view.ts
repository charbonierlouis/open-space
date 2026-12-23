import type { DuplicateAgentFailure } from "../application/duplicate-agent-from-browser";
import { isUnrestrictedAgent, type Agent } from "../domain/agent";
import {
  isAgentNameTaken,
  proposeAgentName,
  reservedAgentNames,
} from "../domain/agent-name-proposal";
import { proposeAgentColor } from "../domain/agent-palette";
import type { Office } from "../domain/office";
import type { RecruitmentProfile } from "../domain/recruitment-catalogue";
import { err, type Result } from "../domain/result";
import type { ToolRef } from "../domain/tool";
import {
  effectiveTools,
  narrowToolAccess,
  resolveToolIds,
  type ToolAccess,
} from "../domain/tool-access";
import { LEVEL_NAMES } from "../domain/tool-policy";
import { agentPermissions, type PermissionRow } from "./agent-permissions-view";
import { UNAVAILABLE_TITLE } from "./organisation-view";
import { skillRows } from "./skill-levels-view";
import { submittableAccess } from "./tool-access-view";

// Modèle de vue de la duplication d'un agent (#444) : la carte « Déjà embauché » et l'étape
// « Dupliquer X ». Les règles (nom pris, couleur, outils, droits) viennent du domaine. Pur.

/** Ce que propose la carte d'un profil déjà embauché. */
export interface DuplicationOffer {
  readonly sourceId: string;
  /** Nom actuel de l'agent embauché (il a pu être renommé depuis la boutique). */
  readonly sourceName: string;
  /** Pourquoi la duplication est impossible ; `null` : possible. */
  readonly blockedReason: string | null;
}

/** Une offre par profil embauché : la source est l'agent réel qui porte ce profil. */
export function duplicationOffers(agents: readonly Agent[]): ReadonlyMap<string, DuplicationOffer> {
  return new Map(
    agents.flatMap((agent) =>
      agent.profileId === null || agent.kind !== "hired"
        ? []
        : [
            [
              agent.profileId,
              {
                sourceId: agent.id,
                sourceName: agent.name,
                blockedReason: isUnrestrictedAgent(agent)
                  ? `Restreignez d'abord ${agent.name} dans sa fiche.`
                  : null,
              },
            ] as const,
          ],
    ),
  );
}

/** Prénom libre pour la copie ; `draw` (dans [0, 1[) est tiré une fois à l'ouverture de l'étape. */
export const proposedName = (input: {
  agents: readonly Agent[];
  profiles: readonly RecruitmentProfile[];
  draw: number;
}): string | null =>
  proposeAgentName(reservedAgentNames(input.agents, input.profiles), () => input.draw);

export const duplicationColor = (source: Agent, agents: readonly Agent[]): string =>
  proposeAgentColor(source.appearance.color, agents);

export function sameColorWarning(
  color: string,
  source: Pick<Agent, "name" | "appearance">,
): string | null {
  return color.toLowerCase() === source.appearance.color.toLowerCase()
    ? `Même couleur que ${source.name} : vous risquez de les confondre.`
    : null;
}

const NAME_TAKEN = "Ce nom est déjà pris.";

export interface NameState {
  readonly value: string;
  readonly message: string | null;
  readonly invalid: boolean;
  /** Le nom permet de créer la copie. */
  readonly usable: boolean;
}

export function duplicateNameState(input: {
  /** Saisie de l'utilisateur ; `null` tant qu'il n'a rien saisi. */
  typed: string | null;
  /** Prénom proposé ; `null` : liste épuisée ; `undefined` : pas encore tiré. */
  proposal: string | null | undefined;
  reserved: readonly string[];
  /** Nom que le serveur a refusé comme déjà pris. */
  rejected: string | null;
}): NameState {
  const value = input.typed ?? input.proposal ?? "";
  if (input.typed === null && input.proposal === undefined) {
    return { value, message: null, invalid: false, usable: false };
  }
  let message: string | null = null;
  if (value.trim() === "") {
    message =
      input.typed === null
        ? "Plus de prénom à proposer : saisissez-en un."
        : "Saisissez un nom pour la copie.";
  } else if (
    isAgentNameTaken(value, input.reserved) ||
    (input.rejected !== null && isAgentNameTaken(value, [input.rejected]))
  ) {
    message = NAME_TAKEN;
  }
  return { value, message, invalid: message !== null, usable: message === null };
}

export interface DuplicationTools {
  /** Outils que le bureau choisi offre. */
  readonly offeredIds: readonly string[];
  readonly access: ToolAccess;
  /** Outils de la source que ce bureau n'offre pas, nommés ; `null` s'il n'en manque aucun. */
  readonly notice: string | null;
}

/** La sélection part toujours de la source (ou du choix de l'utilisateur), réduite au bureau. */
export function duplicationTools(input: {
  companyTools: readonly ToolRef[];
  source: Agent;
  sourceOffice: Office | null;
  targetOffice: Office;
  override: ToolAccess | null;
}): DuplicationTools {
  const { companyTools, source, sourceOffice, targetOffice, override } = input;
  const offeredIds = resolveToolIds(
    targetOffice.toolAccess,
    companyTools.map((tool) => tool.id),
  );
  const missing = effectiveTools(companyTools, sourceOffice, source)
    .filter((tool) => !offeredIds.includes(tool.id))
    .map((tool) => tool.name);
  return {
    offeredIds,
    access:
      override === null
        ? narrowToolAccess(source.toolAccess, offeredIds)
        : submittableAccess(override, offeredIds),
    notice:
      missing.length === 0
        ? null
        : `« ${targetOffice.name} » n'offre pas : ${missing.join(", ")}. La copie ne ${missing.length > 1 ? "les " : "l'"}aura pas.`,
  };
}

export const toolsUnavailableCopyNote = (sourceName: string): string =>
  `La liste des outils n'est pas disponible : la copie recevra les outils de ${sourceName} que le bureau permet.`;

export interface DuplicationRights {
  readonly rows: readonly PermissionRow[];
  readonly skills: readonly { readonly name: string; readonly status: string }[];
  /** Ce que la copie fera sans demander ; `null` si rien. */
  readonly automatic: string | null;
}

/** Les droits réels de la source (et non ceux du profil de la boutique). */
export function duplicationRights(source: Agent): DuplicationRights {
  const rows = agentPermissions(source)?.rows ?? [];
  const skills = skillRows(source.skillLevels ?? {}).map(({ name, level }) => ({
    name,
    status: LEVEL_NAMES[level],
  }));
  const automatic = [
    ...rows.filter((row) => row.status === LEVEL_NAMES.auto).map((row) => row.label),
    ...skills.filter((s) => s.status === LEVEL_NAMES.auto).map((s) => `skill ${s.name}`),
  ];
  return {
    rows,
    skills,
    automatic:
      automatic.length === 0 ? null : `La copie fera sans vous demander : ${automatic.join(", ")}.`,
  };
}

/** Libellés qui suivent le nom saisi (« la copie » s'il est vide), « de » élidé devant voyelle ou h. */
export function duplicationLabels(typedName: string): {
  readonly office: string;
  readonly model: string;
  readonly tools: string;
} {
  const name = typedName.trim();
  const plain = name.normalize("NFD").charAt(0);
  const of = name === "" ? "de la copie" : /[aeiouh]/i.test(plain) ? `d'${name}` : `de ${name}`;
  return { office: `Bureau ${of}`, model: `Modèle Claude ${of}`, tools: `Outils ${of}` };
}

export const duplicateStepTitle = (sourceName: string): string => `Dupliquer ${sourceName}`;

function buttonLabel(name: string, officeName: string | null, pending: boolean, short: boolean) {
  if (pending) return "Création en cours…";
  const copy = name.trim();
  if (copy === "") return "Créer la copie";
  if (officeName === null) return `Créer ${copy}`;
  return short ? `Créer ${copy} · ${officeName}` : `Créer ${copy} dans « ${officeName} »`;
}

export const duplicateButtonLabel = (name: string, officeName: string | null, pending: boolean) =>
  buttonLabel(name, officeName, pending, false);

/** Version courte pour le bouton collant des petits écrans. */
export const duplicateButtonShortLabel = (
  name: string,
  officeName: string | null,
  pending: boolean,
) => buttonLabel(name, officeName, pending, true);

/** Une promesse rejetée (adapter hors contrat) devient un échec « indisponible ». */
export async function attemptDuplicate(
  duplicate: () => Promise<Result<Agent, DuplicateAgentFailure>>,
): Promise<Result<Agent, DuplicateAgentFailure>> {
  try {
    return await duplicate();
  } catch {
    return err({ kind: "unavailable" });
  }
}

export function describeDuplicateFailure(failure: DuplicateAgentFailure): {
  /** Où montrer le message : sous le champ Nom, ou en bas de l'étape. */
  readonly target: "name" | "form";
  readonly message: string;
} {
  switch (failure.kind) {
    case "rejected":
      return failure.code === "agent_name_taken"
        ? { target: "name", message: NAME_TAKEN }
        : { target: "form", message: failure.message };
    case "not_ready":
      return {
        target: "form",
        message: `${UNAVAILABLE_TITLE} : réessayez quand la liste est chargée.`,
      };
    case "unavailable":
      return {
        target: "form",
        message: `${UNAVAILABLE_TITLE} : la copie n'a pas pu être créée, ou le serveur n'a pas répondu à temps (elle a peut-être été créée : la liste a été relue).`,
      };
  }
}
