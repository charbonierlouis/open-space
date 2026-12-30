import {
  AGENT_ACTION_REQUEST_ID_PATTERN,
  CEO_REQUEST_ID_PATTERN,
  DELIVERABLE_KINDS,
  MAX_CEO_PROFILE_ID_LENGTH,
  MAX_CEO_ROUTINE_WEEKDAYS,
  type Id,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";
import { z } from "zod";
import { MAX_DELIVERABLE_SEARCH_LENGTH } from "../../application/list-deliverables";
import { MAX_REGISTRY_QUERY_LENGTH } from "../../application/search-connector-registry";
import { isDefaultWorkflowId } from "../../domain/default-workflows";
import { MISSED_POLICIES } from "../../domain/routine";
import { MAX_TOOL_ID_LENGTH, TOOL_ID_PATTERN, TOOL_KINDS } from "../../domain/tool";

// Validation de la **forme** des requêtes (types, champs requis, clés inconnues, UUID). Aucune règle
// métier ici (longueurs, motifs, bornes : domaine), pour ne pas les dupliquer.

const id = z.uuid();

/**
 * Identifiant d'une action d'agent (#213) : un identifiant mal formé (inventé par le modèle) n'est pas une
 * erreur de requête mais une référence inconnue, que le cas d'usage refuse avec son vrai motif. Il est
 * donc remplacé par un UUID qui n'existe pas, ce qui garde la garde UUID avant tout accès au dépôt.
 */
const UNKNOWN_ID = "00000000-0000-0000-0000-000000000000";
const referencedId = z
  .string()
  .transform((value) => (z.uuid().safeParse(value).success ? value : UNKNOWN_ID));
/** Idem pour un workflow, dont l'identifiant peut aussi être celui d'un workflow par défaut (refusé par le domaine). */
const referencedWorkflowId = z
  .string()
  .transform((value) =>
    isDefaultWorkflowId(value) || z.uuid().safeParse(value).success ? value : UNKNOWN_ID,
  );

/**
 * Identifiant d'un workflow dans un chemin : un UUID (workflow de l'entreprise) ou l'identifiant
 * stable d'un workflow par défaut (#71) ; tout le reste ne peut pas exister (404).
 */
export function parseWorkflowId(value: string): Id | null {
  return parseId(value) ?? (isDefaultWorkflowId(value) ? value : null);
}
const nonEmpty = (value: object) => Object.keys(value).length > 0;
const NON_EMPTY = "Au moins un champ à modifier est requis.";

/** Identifiant d'un segment de chemin : un non-UUID ne peut pas exister (404, pas d'erreur SQL). */
export function parseId(value: string): Id | null {
  const parsed = id.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Identifiant d'un outil dans un chemin : un slug ; tout le reste ne peut pas exister (404). */
export function parseToolId(value: string): string | null {
  return value.length <= MAX_TOOL_ID_LENGTH && TOOL_ID_PATTERN.test(value) ? value : null;
}

// --- Outils de l'entreprise (#116) -----------------------------------------------------------------

/**
 * Forme d'un outil : exactement les champs d'un outil, AUCUN champ de secret (jeton, clé, en-tête,
 * variable d'environnement…) : un champ en plus est refusé (400), sans écho. Type et transport sont des
 * listes fermées (400 sinon) ; URL, commande et chemin sont validés par le domaine (`createTool`).
 */
export const toolCreateSchema = z.strictObject({
  id: z.string().optional(),
  kind: z.enum(TOOL_KINDS),
  name: z.string(),
  path: z.string().optional(),
});

/** Accès d'un bureau ou d'un agent : `inherit`, ou `explicit` avec ses identifiants (validés par le domaine). */
export const toolAccessSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("inherit") }),
  z.strictObject({ mode: z.literal("explicit"), toolIds: z.array(z.string()) }),
]);

// --- Bureaux -------------------------------------------------------------------------------------

const officeFields = {
  name: z.string(),
  workingDirectory: z.string(),
  seats: z.number(),
  // Liste fermée et bornes : règles du domaine (ici, seulement des types).
  ambiance: z.string(),
};
const slot = z.strictObject({ x: z.number(), y: z.number() });
export const officeCreateSchema = z.strictObject({
  ...officeFields,
  ambiance: officeFields.ambiance.optional(),
  slot: slot.optional(),
});
/** Salle de pause (#250) : seulement son emplacement, toujours choisi. */
export const breakRoomCreateSchema = z.strictObject({ slot });
/** Pas de `slot` : déplacer un bureau est hors périmètre (clé inconnue, 400). */
export const officeUpdateSchema = z
  .strictObject(officeFields)
  .partial()
  .refine(nonEmpty, NON_EMPTY);

/** Texte d'une consigne de bureau (#445) : sa longueur est une règle du domaine. */
export const officeGuidelineSchema = z.strictObject({ text: z.string() });

/** Groupe d'agents (#413) : nom et appartenance au bureau sont des règles du domaine. */
export const agentGroupCreateSchema = z.strictObject({ name: z.string(), memberIds: z.array(id) });
export const agentGroupUpdateSchema = agentGroupCreateSchema.partial().refine(nonEmpty, NON_EMPTY);

// --- Entreprise ----------------------------------------------------------------------------------

/**
 * Longueur et contenu du nom : règles du domaine (`updateCompany`). `ceoAutoAssign` : « Laisser le
 * CEO confier directement » (#88). `maxConcurrentAgents` (#409) : bornes vérifiées par le domaine.
 */
export const companyUpdateSchema = z
  .strictObject({
    name: z.string(),
    ceoAutoAssign: z.boolean(),
    maxConcurrentAgents: z.number(),
  })
  .partial()
  .refine(nonEmpty, NON_EMPTY);

// --- Agents --------------------------------------------------------------------------------------

const agentIdentity = {
  name: z.string(),
  role: z.string(),
  systemPrompt: z.string(),
  model: z.string(),
  appearance: z.strictObject({ color: z.string() }),
};
/**
 * Jamais de liste d'outils ni de politique à l'embauche (#187) : les permissions viennent des
 * capacités, calculées par le domaine (`toolPolicyFor`). Valeurs connues et doublons : domaine.
 */
const agentCustomCreateSchema = z.strictObject({
  ...agentIdentity,
  capabilities: z.array(z.string()),
  officeId: id.nullable(),
});
/**
 * Embauche d'un profil (#299) : seul l'identifiant du profil, le bureau et, au choix, le modèle
 * partent du navigateur ; le serveur résout le profil et construit la fiche. Aucun champ de fiche
 * n'est accepté avec `profileId` (clé inconnue : 400), sinon un client forgerait un agent « de profil ».
 */
export const agentProfileHireSchema = z.strictObject({
  profileId: z.string().min(1).max(200),
  officeId: id,
  model: z.string().optional(),
});
export const agentCreateSchema = z.union([agentProfileHireSchema, agentCustomCreateSchema]);
/**
 * Duplication (#444) : les seuls choix du navigateur. Aucun champ de droits ni de fiche (clé
 * inconnue : 400), le serveur les copie de la source.
 */
export const agentDuplicationSchema = z.strictObject({
  officeId: id,
  name: z.string(),
  color: z.string(),
  model: z.string().optional(),
  toolAccess: toolAccessSchema.optional(),
});
/**
 * Modification : aucun outil (`allowedTools`, `requestableTools` : clé inconnue, 400). `toolApproval`
 * ne vaut que pour un agent non restreint, ou en valeur inchangée : règle du domaine (`updateAgent`).
 */
export const agentUpdateSchema = z
  .strictObject({
    ...agentIdentity,
    // La valeur autorisée est une règle du domaine : ici on vérifie seulement qu'il s'agit d'un texte.
    toolApproval: z.custom<ToolApprovalPolicy>((value) => typeof value === "string"),
    officeId: id.nullable(),
  })
  .partial()
  .refine(nonEmpty, NON_EMPTY);
/** Capacités choisies : seule la forme est vérifiée ici, valeurs connues et doublons sont des règles du domaine. */
export const agentRestrictionSchema = z.strictObject({ capabilities: z.array(z.string()) });
/**
 * Droits d'un agent : niveaux par capacité (`levels`) et/ou par skill (`skillLevels`, #209), au moins
 * l'un des deux. Les connecteurs n'ont plus de niveaux ici (#290 : Claude Code les gère). Seule la forme
 * est vérifiée ; valeurs et bornes sont des règles du domaine.
 */
export const agentPermissionsSchema = z
  .strictObject({
    levels: z
      .strictObject({
        read: z.string(),
        edit: z.string(),
        web: z.string(),
        commands: z.string(),
      })
      .optional(),
    skillLevels: z.record(z.string(), z.string()).optional(),
  })
  .refine((body) => body.levels !== undefined || body.skillLevels !== undefined, {
    message: "Précisez `levels` et/ou `skillLevels`.",
  });
/**
 * « Toujours autoriser » (#207) : le nom de l'outil de la demande, jamais un identifiant d'agent ni de
 * droit. Pour l'outil `Skill` (#209), `skill` est le nom de la skill appelée (borné ; sa validité est
 * une règle du domaine) : le serveur recalcule la cible, il ne reçoit jamais le droit à accorder.
 */
export const alwaysAllowSchema = z.strictObject({
  tool: z.string().min(1).max(256),
  skill: z.string().max(256).optional(),
});
export const agentsQuerySchema = z.strictObject({
  officeId: z.union([id, z.literal("none")]).optional(),
});

// --- Catalogue personnel -------------------------------------------------------------------------

// Seulement la forme : valeurs autorisées, bornes et palette sont des règles du domaine. Aucun champ
// d'outils : ils sont dérivés des capacités par le domaine (règle de sécurité).
export const customProfileCreateSchema = z.strictObject({
  name: z.string(),
  jobTitle: z.string(),
  instructions: z.string(),
  capabilities: z.array(z.string()),
  model: z.string(),
  color: z.string(),
});

// --- Tâches --------------------------------------------------------------------------------------

/** Une tâche est confiée à un agent ou à un groupe (#415), jamais aux deux. */
const oneAssignee = (value: { agentId?: string | null; groupId?: string | null }) =>
  !value.agentId || !value.groupId;
const ONE_ASSIGNEE = "Choisissez un agent ou un groupe, pas les deux.";

export const taskCreateSchema = z
  .strictObject({
    officeId: id,
    title: z.string(),
    description: z.string(),
    agentId: id.nullable().optional(),
    groupId: id.nullable().optional(),
  })
  .refine(oneAssignee, ONE_ASSIGNEE);
/**
 * Suite d'une étape d'un workflow créé par un agent (#213) : « Terminer » ou une autre étape. Forme
 * seulement ; l'existence de l'étape est une règle du domaine.
 */
const agentContinuation = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("end") }),
  z.strictObject({ kind: z.literal("step"), stepId: z.string() }),
]);

/** Étape d'un brouillon de workflow d'un agent : forme seulement (textes, agent et suites : domaine). */
const agentWorkflowStep = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("work"),
    id: z.string(),
    title: z.string(),
    instructions: z.string(),
    agentId: z.string(),
    next: agentContinuation,
  }),
  z.strictObject({
    type: z.literal("check"),
    id: z.string(),
    title: z.string(),
    instructions: z.string(),
    agentId: z.string(),
    onOk: agentContinuation,
    onKo: agentContinuation,
  }),
]);

/**
 * Demande d'un agent relayée par l'onglet (`agent.action`, #212, #213) : forme seulement, les textes
 * (titre, brouillon de workflow) et toutes les règles sont jugés par le domaine, qui fait foi (refus
 * rendu comme issue : un brouillon aux valeurs invalides n'est pas une erreur HTTP). `requestId` :
 * motif du protocole, clé d'idempotence.
 */
export const agentActionRequestSchema = z.strictObject({
  requestId: z.string().regex(AGENT_ACTION_REQUEST_ID_PATTERN),
  taskId: id,
  attemptId: id,
  agentId: id,
  action: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("create_task"),
      title: z.string(),
      description: z.string().optional(),
      agentId: id.optional(),
      officeId: id.optional(),
      workflowId: referencedWorkflowId.optional(),
    }),
    z.strictObject({
      kind: z.literal("create_workflow"),
      name: z.string(),
      description: z.string(),
      steps: z.array(agentWorkflowStep),
      startStepId: z.string(),
      maxLoops: z.number(),
    }),
    z.strictObject({
      kind: z.literal("start_workflow"),
      workflowId: referencedWorkflowId,
      taskId: referencedId,
    }),
  ]),
});
export const taskUpdateSchema = z
  .strictObject({ title: z.string(), description: z.string(), agentId: id.nullable(), groupId: id })
  .partial()
  .refine(nonEmpty, NON_EMPTY)
  .refine((value) => value.agentId === undefined || value.groupId === undefined, ONE_ASSIGNEE);
/**
 * `feedback` (retour de relecture) n'existe que pour `rework` ; sa longueur est une règle du domaine.
 * Toute autre action le refuse (clé inconnue).
 */
export const taskTransitionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("approve") }),
  z.strictObject({ action: z.literal("rework"), feedback: z.string().optional() }),
  z.strictObject({ action: z.literal("reset") }),
  z.strictObject({ action: z.literal("retry") }),
]);
/** Réponse à la question d'un agent (#260) : `attemptId` désigne la question ; longueur : domaine. */
export const taskAnswerSchema = z.strictObject({ attemptId: id, answer: z.string() });
/**
 * Décision du CEO acceptée (#88) : seul `assign` existe côté serveur (une suggestion d'embauche
 * n'affecte rien). Longueurs et existence de l'agent : règles du domaine.
 */
export const ceoAssignmentSchema = z.strictObject({
  agentId: id,
  reason: z.string(),
  reformulatedPrompt: z.string().optional(),
  /** Qui a choisi l'agent (défaut `ceo`) ; « user » refuse une consigne reformulée (domaine). */
  source: z.enum(["ceo", "user"]).optional(),
});
export const tasksQuerySchema = z.strictObject({
  officeId: id.optional(),
  agentId: id.optional(),
  status: z.enum(["backlog", "todo", "in_progress", "review", "done"]).optional(),
  // Bornes métier (limit 1..200, offset ≥ 0) validées par le cas d'usage `ListTasks`.
  limit: z.string().regex(/^\d+$/).transform(Number).optional(),
  offset: z.string().regex(/^\d+$/).transform(Number).optional(),
});

// --- Répartition ---------------------------------------------------------------------------------

/** Plafond des sessions : le bridge n'en exécute que quelques-unes (capacité), 64 laisse de la marge. */
const MAX_DISPATCH_CAPACITY = 64;
/** Sessions rapportées par le bridge, tâches en pause comprises (#423) : voir `task-execution`. */
const MAX_REPORTED_SESSIONS = 256;

/** Sessions vivantes rapportées par le navigateur. */
const aliveSessions = z
  .array(z.strictObject({ taskId: id, attemptId: id }))
  .max(MAX_DISPATCH_CAPACITY);

export const dispatchSchema = z.strictObject({
  capacity: z.number().int().min(1).max(MAX_DISPATCH_CAPACITY),
  /** Facultatif (#465) : sans lui, aucune étape réservée n'est libérée. */
  alive: aliveSessions.optional(),
});
export const reconcileSchema = z.strictObject({
  // `paused` (#423) : la session est en pause sur l'ordinateur. Ces tâches ne prennent pas de place :
  // elles peuvent dépasser la capacité.
  alive: z
    .array(z.strictObject({ taskId: id, attemptId: id, paused: z.boolean().optional() }))
    .max(MAX_REPORTED_SESSIONS),
});
/** `POST /api/tasks/:id/resume` : capacité de l'ordinateur relié, comme pour la répartition. */
export const resumeSchema = dispatchSchema.pick({ capacity: true });

// --- Exécution d'un workflow (#73) ---------------------------------------------------------------

/**
 * Lancer un workflow sur une tâche : le workflow seul (UUID ou identifiant d'un workflow par défaut,
 * refusé ensuite par le domaine). L'affectation se déduit des étapes : agent de chaque étape
 * existant et rangé dans un bureau, règles du domaine (409 / 422).
 */
export const workflowRunStartSchema = z.strictObject({
  workflowId: z.string().refine((value) => parseWorkflowId(value) !== null),
});

/** « Relancer » et « Arrêter » ne portent aucune donnée : un objet vide (toute clé est refusée). */
export const workflowRunCommandSchema = z.strictObject({});

// --- Registre des connecteurs (#195) --------------------------------------------------------------

/** Recherche : un seul paramètre `q`, borné en longueur (la borne basse est celle du cas d'usage). */
export const connectorRegistryQuerySchema = z.strictObject({
  q: z.string().max(MAX_REGISTRY_QUERY_LENGTH),
});

// --- Journal -------------------------------------------------------------------------------------

export const DEFAULT_ACTIVITY_LIMIT = 50;
export const activityQuerySchema = z.strictObject({
  officeId: id.optional(),
  agentId: id.optional(),
  taskId: id.optional(),
  before: id.optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).optional(),
});

// --- Livrables (#124) ------------------------------------------------------------------------------

/** Filtres de la galerie ; bornes de page (1..200) validées par `ListDeliverables`. */
export const deliverablesQuerySchema = z.strictObject({
  officeId: id.optional(),
  agentId: id.optional(),
  taskId: id.optional(),
  kind: z.enum(DELIVERABLE_KINDS).optional(),
  q: z.string().max(MAX_DELIVERABLE_SEARCH_LENGTH).optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).optional(),
  offset: z.string().regex(/^\d+$/).transform(Number).optional(),
});

// --- Modèles d'entreprise (#85) ------------------------------------------------------------------

/** Forme seulement : modèle inconnu, projet manquant ou invalide sont des règles du cas d'usage. */
export const companyTemplateApplySchema = z.strictObject({
  templateId: z.string(),
  projects: z.record(z.string(), z.string()),
  /** Outils choisis à l'étape 3 (#116), facultatifs : ajoutés à l'entreprise dans la même transaction. */
  tools: z.array(toolCreateSchema).optional(),
});

// --- Workflows (#71) -----------------------------------------------------------------------------

// Seulement la forme : suites existantes, accessibilité, boucles, longueurs, agents et limite de
// tours sont des règles du domaine. Une étape de travail n'a qu'une `next`, un contrôle `onOk` et
// `onKo` (clé en trop : 400).
const continuation = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("end") }),
  z.strictObject({ kind: z.literal("step"), stepId: z.string() }),
]);
const stepFields = {
  id: z.string(),
  title: z.string(),
  instructions: z.string(),
  agentId: z.string().nullable(),
  /** Groupe à la place d'un agent (#417) ; l'un ou l'autre : règle du domaine. */
  groupId: z.string().nullable().optional(),
};
const workflowStep = z.discriminatedUnion("type", [
  z.strictObject({ ...stepFields, type: z.literal("work"), next: continuation }),
  z.strictObject({
    ...stepFields,
    type: z.literal("check"),
    onOk: continuation,
    onKo: continuation,
  }),
]);
const workflowFields = {
  name: z.string(),
  description: z.string(),
  steps: z.array(workflowStep),
  startStepId: z.string(),
  maxLoops: z.number(),
};
/** `description` (vide) et `maxLoops` (3) ont une valeur par défaut, appliquée par le handler. */
export const workflowCreateSchema = z.strictObject({
  ...workflowFields,
  description: workflowFields.description.optional(),
  maxLoops: workflowFields.maxLoops.optional(),
});
export const workflowUpdateSchema = z
  .strictObject(workflowFields)
  .partial()
  .refine(nonEmpty, NON_EMPTY);
/** Nom de la copie (facultatif) : longueur validée par le domaine. */
export const workflowDuplicateSchema = z.strictObject({ name: z.string().optional() });

// --- Routines (#122) -----------------------------------------------------------------------------

// Seulement la forme : bornes des heures, jours, fuseau, cron, fréquence minimale et dates sont des
// règles du domaine (422). Un type de planning ou de destinataire inconnu est refusé (400).
const timeOfDay = z.strictObject({ hour: z.number(), minute: z.number() });
const routineSchedule = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("once"), at: z.number() }),
  z.strictObject({ kind: z.literal("daily"), time: timeOfDay }),
  z.strictObject({ kind: z.literal("weekly"), days: z.array(z.number()), time: timeOfDay }),
  z.strictObject({ kind: z.literal("monthly"), dayOfMonth: z.number(), time: timeOfDay }),
  z.strictObject({ kind: z.literal("cron"), expression: z.string() }),
]);
const routineAssignee = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("agent"), agentId: id }),
  z.strictObject({ kind: z.literal("ceo") }),
  // UUID ou identifiant d'un workflow par défaut : tout autre texte ne peut pas exister (et une
  // colonne `uuid` le refuserait en erreur SQL) ; c'est une erreur de forme, comme un `agentId`.
  z.strictObject({
    kind: z.literal("workflow"),
    workflowId: z.string().refine((value) => parseWorkflowId(value) !== null),
  }),
]);
const routineFields = {
  title: z.string(),
  description: z.string(),
  officeId: id,
  assignee: routineAssignee,
  schedule: routineSchedule,
  timeZone: z.string(),
  endsAt: z.number().nullable(),
  missedPolicy: z.enum(MISSED_POLICIES),
};
/** `officeId` (déduit de l'agent ou du CEO), `endsAt` (sans fin) et `missedPolicy` (`run_once`) sont facultatifs. */
export const routineCreateSchema = z.strictObject({
  ...routineFields,
  officeId: routineFields.officeId.optional(),
  endsAt: routineFields.endsAt.optional(),
  missedPolicy: routineFields.missedPolicy.optional(),
});
export const routineUpdateSchema = z
  .strictObject({ ...routineFields, status: z.enum(["active", "paused"]) })
  .partial()
  .refine(nonEmpty, NON_EMPTY);
/** « Lancer une fois » : aucun paramètre (un corps `{}` est requis comme pour toute écriture). */
export const routineRunSchema = z.strictObject({});
export const routineHistoryQuerySchema = z.strictObject({
  limit: z.string().regex(/^\d+$/).transform(Number).optional(),
});
export const DEFAULT_ROUTINE_HISTORY_LIMIT = 20;

// --- Discussion avec le CEO (#126) -------------------------------------------------------------------

/** Longueur et contenu du message : règles du domaine (`appendMessage`). */
export const conversationMessageSchema = z.strictObject({ content: z.string() });
export const conversationQuerySchema = z.strictObject({
  limit: z.string().regex(/^\d+$/).transform(Number).optional(),
  before: z.string().regex(/^\d+$/).transform(Number).optional(),
});
/** Proposition de tâche : la forme d'avant #223, sans `kind`. */
const ceoTaskProposal = z.strictObject({
  title: z.string(),
  description: z.string().nullable().optional(),
  officeId: id,
  agentId: id,
  reason: z.string(),
});
/**
 * Proposition de routine (#223) : seulement la forme (trois sortes de planning, au plus sept jours) ;
 * bornes des heures et jours, fuseau, titre, consigne et raison sont des règles du domaine
 * (la proposition est alors retirée, `proposalDropped`). Un `kind` inconnu est refusé (422).
 */
const ceoRoutineProposal = z.strictObject({
  kind: z.literal("routine"),
  title: z.string(),
  description: z.string().nullable().optional(),
  officeId: id,
  agentId: id,
  schedule: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("daily"), time: timeOfDay }),
    z.strictObject({
      kind: z.literal("weekly"),
      days: z.array(z.number()).max(MAX_CEO_ROUTINE_WEEKDAYS),
      time: timeOfDay,
    }),
    z.strictObject({ kind: z.literal("monthly"), dayOfMonth: z.number(), time: timeOfDay }),
  ]),
  timeZone: z.string(),
  reason: z.string(),
});
/** Proposition de recrutement (#302) : profil, place libre et raison sont des règles du domaine. */
const ceoRecruitmentProposal = z.strictObject({
  kind: z.literal("recruitment"),
  profileId: z.string().min(1).max(MAX_CEO_PROFILE_ID_LENGTH),
  officeId: id,
  reason: z.string(),
});
/** Réponse du CEO : texte et proposition éventuelle (bornes, bureau, agent : règles du domaine). */
export const ceoReplySchema = z.strictObject({
  conversationId: id,
  /** Demande à laquelle le CEO répond : l'enregistrement est idempotent par `requestId`. */
  requestId: z.string().regex(CEO_REQUEST_ID_PATTERN),
  content: z.string(),
  proposal: z.union([ceoTaskProposal, ceoRoutineProposal, ceoRecruitmentProposal]).optional(),
});
/** « Nouvelle conversation » : aucun paramètre (un corps `{}` est requis comme pour toute écriture). */
export const conversationNewSchema = z.strictObject({});
/** Sans `upToSeq`, tout ce qui est écrit est marqué lu. */
export const conversationReadSchema = z.strictObject({
  upToSeq: z.number().int().nonnegative().optional(),
});
/** « Modifier » avant de créer : les corrections de l'utilisateur ; bornes et références : domaine. */
export const proposalAcceptSchema = z.strictObject({
  title: z.string().optional(),
  description: z.string().optional(),
  officeId: id.optional(),
  agentId: id.nullable().optional(),
});
export const proposalDeclineSchema = z.strictObject({});

// --- Discussion avec un agent (#403) --------------------------------------------------------------

/** Longueur et contenu : règles du domaine (`appendAgentMessage`). */
export const agentChatMessageSchema = z.strictObject({ content: z.string() });
export const agentChatReplySchema = z.strictObject({
  conversationId: id,
  requestId: z.string().regex(CEO_REQUEST_ID_PATTERN),
  content: z.string(),
});
export const agentConversationNewSchema = z.strictObject({});
