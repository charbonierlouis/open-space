import { MAX_OFFICE_SEATS } from "@open-space/shared/domain";
import type { Agent } from "./agent";
import type { Ambiance } from "./ambiance";
import type { Creation } from "./entity";
import { conflict, type OrganisationError } from "./errors";
import { chooseSlot } from "./floor-slot";
import type { Office } from "./office";
import { ok, type Result } from "./result";
import { INHERIT_TOOL_ACCESS } from "./tool-access";

// Le CEO (#87) : chaque entreprise a exactement un bureau du CEO (`Office.kind === "ceo"`) et un
// agent CEO (`Agent.kind === "ceo"`), créés avec l'entreprise (`FoundCompany`). Ils ne sont pas
// personnalisables : ni renommer, ni changer d'ambiance, ni déplacer, ni supprimer le bureau ; ni
// embaucher dedans ; ni modifier, déplacer ou renvoyer le CEO. Le CEO n'a pas de projet (le dossier
// de travail de son bureau est vide) et aucun outil : il ne lance aucune session de travail, il
// décidera seulement à qui confier une tâche (#88).

export const CEO_OFFICE_NAME = "Bureau du CEO";
export const CEO_NAME = "CEO";
export const CEO_ROLE = "Directeur général";

/** Ambiance fixe de la pièce d'honneur (non modifiable, voir `ensureOfficeNotCeo`). */
const CEO_AMBIANCE: Ambiance = "carpet";

const CEO_SYSTEM_PROMPT =
  "Tu es le CEO de l'entreprise. Tu ne lis ni ne modifies aucun fichier : tu analyses chaque tâche " +
  "qu'on te confie et tu décides à quel membre de l'équipe la transmettre, en justifiant ton choix.";

const OK = ok(undefined);

export const isCeoOffice = (office: Pick<Office, "kind">): boolean => office.kind === "ceo";
export const isCeoAgent = (agent: Pick<Agent, "kind">): boolean => agent.kind === "ceo";

/**
 * Bureau du CEO : un seul par entreprise (`ceo_office_exists` sinon). L'emplacement réservé est le
 * premier emplacement libre de l'étage (règles de `chooseSlot`) : l'origine pour une entreprise
 * neuve, une cellule voisine jamais occupée sinon. Aucun projet (dossier vide), effectif maximal
 * (la taille de la pièce, plus grande, relève de la scène), ambiance fixe.
 */
export function openCeoOffice(
  { id, now }: Creation,
  existing: readonly Pick<Office, "kind" | "slot">[],
): Result<Office, OrganisationError> {
  if (existing.some(isCeoOffice)) {
    return conflict("ceo_office_exists", "Cette entreprise a déjà un bureau du CEO.");
  }
  const slot = chooseSlot(existing.map((office) => office.slot));
  if (!slot.ok) return slot;
  return ok({
    id,
    kind: "ceo",
    name: CEO_OFFICE_NAME,
    workingDirectory: "",
    seats: MAX_OFFICE_SEATS,
    slot: slot.value,
    ambiance: CEO_AMBIANCE,
    toolAccess: INHERIT_TOOL_ACCESS,
    guidelines: [],
    createdAt: now,
    updatedAt: now,
  });
}

/** Agent CEO, installé dans son bureau : sans outil, il ne travaille sur aucun projet. */
export function engageCeo({ id, now }: Creation, office: Pick<Office, "id">): Agent {
  return {
    id,
    kind: "ceo",
    profileId: null,
    name: CEO_NAME,
    role: CEO_ROLE,
    systemPrompt: CEO_SYSTEM_PROMPT,
    allowedTools: [],
    toolApproval: "ask_always",
    model: "",
    officeId: office.id,
    appearance: { color: "#c9a227" },
    toolAccess: INHERIT_TOOL_ACCESS,
    createdAt: now,
    updatedAt: now,
  };
}

/** Modifier, déplacer ou fermer un bureau : refusé pour celui du CEO. */
export function ensureOfficeNotCeo(office: Pick<Office, "kind">): Result<void, OrganisationError> {
  return isCeoOffice(office)
    ? conflict(
        "ceo_office_locked",
        "Le bureau du CEO ne peut être ni renommé, ni modifié, ni déplacé, ni supprimé.",
      )
    : OK;
}

/** Embaucher dans un bureau, ou y envoyer un agent : refusé pour le bureau du CEO. */
export function ensureOfficeAcceptsHires(
  office: Pick<Office, "kind">,
): Result<void, OrganisationError> {
  return isCeoOffice(office)
    ? conflict("ceo_office_no_hiring", "On ne peut pas embaucher dans le bureau du CEO.")
    : OK;
}

/** Modifier, déplacer ou renvoyer un agent : refusé pour le CEO. */
export function ensureAgentNotCeo(agent: Pick<Agent, "kind">): Result<void, OrganisationError> {
  return isCeoAgent(agent)
    ? conflict(
        "ceo_locked",
        "Le CEO est un agent système : il ne peut être ni modifié, ni déplacé, ni renvoyé.",
      )
    : OK;
}
