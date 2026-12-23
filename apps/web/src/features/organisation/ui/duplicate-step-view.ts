import { AGENT_CAPABILITIES, type AgentCapability } from "@open-space/shared/domain";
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
import { capabilityLevelsOf, type CapabilityLevel } from "../domain/tool-policy";
import { CAPABILITY_LABELS } from "./capability-labels";
import type { SeatChoice } from "./hire-step-view";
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

export const NAME_HELP = "80 caractères au plus. Proposé automatiquement, modifiable.";

export interface NameState {
  readonly value: string;
  /** Message qui remplace l'aide du champ ; une erreur seulement si `invalid`. */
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
  if (value.trim() === "") {
    // Liste épuisée à l'ouverture : une invitation, pas un reproche tant que rien n'est saisi.
    return input.typed === null
      ? {
          value,
          message: "Plus de prénom à proposer : saisissez-en un.",
          invalid: false,
          usable: false,
        }
      : { value, message: "Saisissez un nom.", invalid: true, usable: false };
  }
  const taken =
    isAgentNameTaken(value, input.reserved) ||
    (input.rejected !== null && isAgentNameTaken(value, [input.rejected]));
  return { value, message: taken ? NAME_TAKEN : null, invalid: taken, usable: !taken };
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
  /** Nom saisi pour la copie. */
  copyName: string;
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
    notice: removedToolsNotice(missing, targetOffice.name, copyNameOr(input.copyName)),
  };
}

const copyNameOr = (name: string): string => name.trim() || "la copie";

const capitalized = (text: string): string =>
  text.charAt(0).toLocaleUpperCase("fr") + text.slice(1);

/** « A », « A et B », « A, B et C ». */
const enumerated = (items: readonly string[]): string =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} et ${items.at(-1)}`;

function removedToolsNotice(
  missing: readonly string[],
  officeName: string,
  copy: string,
): string | null {
  if (missing.length === 0) return null;
  const several = missing.length > 1;
  return `${enumerated(missing)} ${several ? "ne sont pas proposés" : "n'est pas proposé"} dans « ${officeName} » : ${copy} ne ${several ? "les " : "l'"}aura pas.`;
}

export const toolsOriginLine = (sourceName: string, officeName: string): string =>
  `Repris de ${sourceName}, dans la limite de ce que le bureau « ${officeName} » propose.`;

export const toolsUnavailableCopyNote = (sourceName: string): string =>
  `La liste des outils n'est pas disponible : la copie recevra les outils de ${sourceName} que le bureau permet.`;

export interface RightsGroup {
  readonly title: string;
  readonly text: string;
}

const RIGHTS_GROUPS: readonly { readonly level: CapabilityLevel; readonly title: string }[] = [
  { level: "auto", title: "Sans demander" },
  { level: "ask", title: "Avec votre accord" },
  { level: "never", title: "Jamais" },
];

/** Capacités et skills réglées de la source, à un niveau donné. */
function rightsAt(source: Agent, level: CapabilityLevel) {
  const levels = capabilityLevelsOf(source);
  return {
    capabilities: AGENT_CAPABILITIES.filter((capability) => levels[capability] === level),
    skills: skillRows(source.skillLevels ?? {})
      .filter((skill) => skill.level === level)
      .map((skill) => skill.name),
  };
}

/** Les droits réels de la source (et non ceux du profil de la boutique) ; un groupe vide est omis. */
export function duplicationRights(source: Agent): RightsGroup[] {
  return RIGHTS_GROUPS.flatMap(({ level, title }) => {
    const { capabilities, skills } = rightsAt(source, level);
    const labels = [
      ...capabilities.map((capability) => CAPABILITY_LABELS[capability]),
      ...skills.map((skill) => `skill ${skill}`),
    ];
    if (labels.length === 0) return [];
    const [first, ...rest] = labels;
    const lowered = rest.map((label) => label.charAt(0).toLocaleLowerCase("fr") + label.slice(1));
    return [{ title, text: capitalized([first, ...lowered].join(", ")) }];
  });
}

const ASKED: Readonly<Record<AgentCapability, string>> = {
  read: "de lire un fichier",
  edit: "de modifier un fichier",
  web: "de consulter un site web",
  commands: "de lancer une commande",
};

/** La lecture automatique est la norme : elle n'appelle aucune mise en garde. */
const UNASKED: Readonly<Partial<Record<AgentCapability, string>>> = {
  edit: "modifiera des fichiers",
  commands: "lancera des commandes",
};

/** L'encart : ce que la copie demandera, puis ce qu'elle fera sans demander. */
export function duplicationWarning(input: { source: Agent; copyName: string }): string {
  const copy = capitalized(copyNameOr(input.copyName));
  const ask = rightsAt(input.source, "ask");
  const auto = rightsAt(input.source, "auto");
  const asked = [
    ...ask.capabilities.map((capability) => ASKED[capability]),
    ...ask.skills.map((skill) => `d'utiliser la skill ${skill}`),
  ];
  const unasked = [
    ...auto.capabilities.flatMap((capability) => UNASKED[capability] ?? []),
    ...auto.skills.map((skill) => `utilisera la skill ${skill}`),
  ];
  if (asked.length === 0 && unasked.length === 0) {
    return `${copy} ne peut que lire : tout le reste lui est interdit.`;
  }
  const sentences: string[] = [];
  if (asked.length > 0) sentences.push(`${copy} lèvera la main avant ${asked.join(" ou ")}.`);
  // Le nom est répété : le pronom du profil de la source ne vaut pas pour le prénom de la copie.
  if (unasked.length > 0) sentences.push(`${copy} ${enumerated(unasked)} sans vous demander.`);
  return sentences.join(" ");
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

export const duplicateStepSubtitle = (role: string): string =>
  `${role} · La copie s'installera au premier poste libre du bureau choisi.`;

export const seatLine = (choice: Pick<SeatChoice, "projectLine" | "freeLabel">): string =>
  `${choice.projectLine} · ${choice.freeLabel}`;

/** Encre de l'initiale sur la couleur choisie : noir ou blanc, le plus contrasté des deux. */
export function initialInk(color: string): "#000000" | "#ffffff" {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  // Au-delà de cette luminance, le noir contraste davantage que le blanc.
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}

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

const CREATION_FAILED =
  "La copie n'a pas pu être créée. Votre saisie est conservée : réessayez dans un instant.";

export const SOURCE_GONE = "Cet agent n'existe plus. Rien n'a été créé : revenez à la boutique.";

const TOOLS_CHANGED =
  "Les outils disponibles ont changé : la sélection a été mise à jour. Vérifiez-la, puis réessayez.";

export function describeDuplicateFailure(failure: DuplicateAgentFailure): {
  /** Sous le champ Nom, en bas de l'étape, source disparue ou outils à relire. */
  readonly target: "name" | "form" | "source" | "tools";
  readonly message: string;
} {
  if (failure.kind !== "rejected") return { target: "form", message: CREATION_FAILED };
  if (failure.code === "agent_name_taken") return { target: "name", message: NAME_TAKEN };
  if (failure.code === "not_found") return { target: "source", message: SOURCE_GONE };
  if (failure.code === "invalid" && failure.field === "toolIds") {
    return { target: "tools", message: TOOLS_CHANGED };
  }
  return { target: "form", message: failure.message };
}

/** Refus « nom pris » du serveur, avec la liste que l'on connaissait alors (`null` : pas encore notée). */
export interface NameRefusal {
  readonly name: string;
  readonly seen: object | null;
}

/**
 * Le nom encore refusé : le refus vaut tant qu'aucune relecture n'a remplacé la liste ; ensuite c'est
 * la liste relue qui dit si le nom est pris.
 */
export const refusedName = (refusal: NameRefusal | null, roster: object): string | null =>
  refusal && (refusal.seen === null || refusal.seen === roster) ? refusal.name : null;

/** Envois restés sans réponse : la copie existe peut-être. */
export interface UncertainAttempts {
  /** Agents connus avant le PREMIER envoi incertain : la copie n'en fait pas partie. */
  readonly knownIds: ReadonlySet<string>;
  /** Noms de tous les envois incertains. */
  readonly names: readonly string[];
}

export const rememberUncertain = (
  previous: UncertainAttempts | null,
  name: string,
  knownIds: ReadonlySet<string>,
): UncertainAttempts => ({
  knownIds: previous?.knownIds ?? knownIds,
  names: [...(previous?.names ?? []), name],
});

/** La copie apparue depuis (agent nouveau, sans profil, à un nom envoyé), ou `null`. */
export function createdCopyName(
  agents: readonly Agent[],
  uncertain: UncertainAttempts | null,
): string | null {
  if (!uncertain) return null;
  const copy = agents.find(
    (agent) =>
      !uncertain.knownIds.has(agent.id) &&
      agent.profileId === null &&
      uncertain.names.includes(agent.name),
  );
  return copy?.name ?? null;
}

export const createdCopyMessage = (name: string): string =>
  `La réponse s'est perdue, mais ${name} est pourtant déjà dans votre équipe : retournez à la boutique.`;
