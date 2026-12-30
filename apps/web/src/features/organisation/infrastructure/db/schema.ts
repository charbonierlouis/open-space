import { DELIVERABLE_KINDS, DELIVERABLE_ORIGINS, type TaskUsage } from "@open-space/shared/domain";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { DEFAULT_AGENT_LIMIT, MAX_AGENT_LIMIT, MIN_AGENT_LIMIT } from "../../domain/agent-limit";
import { AMBIANCES } from "../../domain/ambiance";
import { MAX_SLOT_COORDINATE } from "../../domain/floor-slot";
import type { OfficeGuideline } from "../../domain/office-guideline";
import { MODEL_CHOICES } from "../../domain/model-choice";
import { TOOL_KINDS, TOOL_TRANSPORTS } from "../../domain/tool";
import type { ToolAccess } from "../../domain/tool-access";
import type { MessageProposal } from "../../domain/task-proposal";
import type { WorkflowStep } from "../../domain/workflow";
import type { StepRecord } from "../../domain/workflow-run";
import { MISSED_POLICIES, ROUTINE_SKIP_REASONS } from "../../domain/routine";
import type { RoutineSchedule } from "../../domain/routine-schedule";
import type {
  CeoDecisionSource,
  PendingQuestion,
  TaskCeoDecision,
  TaskExchange,
  TaskFailure,
} from "../../domain/task";

// Schéma Postgres du contexte Organisation (docs/architecture.md, « Organisation (#5) »). Les
// contraintes SQL ne sont qu'un filet : les invariants vivent dans le domaine. Clés `uuid` fournies
// par l'application ; horodatages `timestamptz` (convertis en ms par `mappers.ts`).

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" }).notNull();

/**
 * Entreprise : racine de cloisonnement (#76). Toutes les tables métier y sont rattachées par
 * `company_id`. `owner_user_id` = identifiant du compte propriétaire (texte opaque du fournisseur
 * d'identité) ; nul = entreprise héritée des données d'avant les comptes, en attente de son premier
 * propriétaire.
 */
/** Trace lue en base : les traces d'avant le champ `source` n'en ont pas (voir `readCeoDecisionSource`). */
type StoredCeoDecision = Omit<TaskCeoDecision, "source"> & { readonly source?: CeoDecisionSource };

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    ownerUserId: text("owner_user_id"),
    claimedLegacy: boolean("claimed_legacy").notNull().default(false),
    // « Laisser le CEO confier directement » (#88) : désactivé par défaut.
    ceoAutoAssign: boolean("ceo_auto_assign").notNull().default(false),
    // Nombre maximal d'agents au travail en même temps (#409).
    maxConcurrentAgents: integer("max_concurrent_agents").notNull().default(DEFAULT_AGENT_LIMIT),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (table) => [
    // Un compte, une entreprise (filet : le verrou de résolution l'impose déjà côté application).
    uniqueIndex("companies_owner_user_id_unique")
      .on(table.ownerUserId)
      .where(sql`${table.ownerUserId} IS NOT NULL`),
    // Au plus une entreprise héritée à la fois : jamais deux rattachements possibles.
    uniqueIndex("companies_single_legacy")
      .on(sql`(${table.ownerUserId} IS NULL)`)
      .where(sql`${table.ownerUserId} IS NULL`),
    check(
      "companies_max_concurrent_agents_range",
      sql`${table.maxConcurrentAgents} BETWEEN ${sql.raw(String(MIN_AGENT_LIMIT))} AND ${sql.raw(String(MAX_AGENT_LIMIT))}`,
    ),
  ],
);

/** Rattachement obligatoire à une entreprise (clé étrangère, jamais supprimée en cascade). */
const companyId = () =>
  uuid("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "restrict" });

/**
 * Salle de pause (#250) : au plus une par entreprise (clé primaire `company_id`). Table à part, car ce
 * n'est pas un bureau. Aucune contrainte n'empêche un bureau d'occuper la même cellule : c'est le verrou
 * de création (`lockCreation`), pris par les deux ajouts, qui le garantit.
 */
export const breakRooms = pgTable(
  "break_rooms",
  {
    companyId: companyId().primaryKey(),
    slotX: integer("slot_x").notNull(),
    slotY: integer("slot_y").notNull(),
    createdAt: instant("created_at"),
  },
  (table) => [
    check(
      "break_rooms_slot_bounds_check",
      sql`${table.slotX} BETWEEN -${sql.raw(String(MAX_SLOT_COORDINATE))} AND ${sql.raw(String(MAX_SLOT_COORDINATE))} AND ${table.slotY} BETWEEN -${sql.raw(String(MAX_SLOT_COORDINATE))} AND ${sql.raw(String(MAX_SLOT_COORDINATE))}`,
    ),
  ],
);

/**
 * Accès aux outils (#116) : `{ "mode": "inherit" }` ou `{ "mode": "explicit", "toolIds": [...] }`.
 * Par défaut `inherit` : les lignes existantes héritent de tout, ce qui ne change rien.
 */
const toolAccess = () =>
  jsonb("tool_access").$type<ToolAccess>().notNull().default({ mode: "inherit" });

export const offices = pgTable(
  "offices",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    // `standard` ou `ceo` (bureau du CEO, un seul par entreprise, voir `domain/ceo.ts`).
    kind: text("kind").notNull().default("standard"),
    name: text("name").notNull(),
    workingDirectory: text("working_directory").notNull(),
    seats: integer("seats").notNull(),
    // Emplacement sur l'étage (cellule) et ambiance : voir `domain/floor-slot.ts` et `ambiance.ts`.
    slotX: integer("slot_x").notNull(),
    slotY: integer("slot_y").notNull(),
    ambiance: text("ambiance").notNull(),
    // Accès aux outils de l'entreprise (#116) : identifiants seulement, jamais de copie d'outil.
    toolAccess: toolAccess(),
    // Consignes du bureau (#445), dans l'ordre de création. Par défaut vide : les lignes existantes,
    // et celles qu'écrit encore l'ancien code pendant un déploiement, n'en ont aucune.
    guidelines: jsonb("guidelines").$type<OfficeGuideline[]>().notNull().default([]),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (table) => [
    check("offices_seats_check", sql`${table.seats} BETWEEN 3 AND 6`),
    // Filets SQL, dérivés du domaine (bornes et liste y vivent). La migration 0001 reste figée.
    check(
      "offices_slot_bounds_check",
      sql`${table.slotX} BETWEEN -${sql.raw(String(MAX_SLOT_COORDINATE))} AND ${sql.raw(String(MAX_SLOT_COORDINATE))} AND ${table.slotY} BETWEEN -${sql.raw(String(MAX_SLOT_COORDINATE))} AND ${sql.raw(String(MAX_SLOT_COORDINATE))}`,
    ),
    check(
      "offices_ambiance_check",
      sql`${table.ambiance} IN (${sql.raw(AMBIANCES.map((ambiance) => `'${ambiance}'`).join(", "))})`,
    ),
    check("offices_kind_check", sql`${table.kind} IN ('standard', 'ceo')`),
    // Exactement un bureau du CEO au plus par entreprise (#87) : l'index partiel est le filet de
    // l'invariant du domaine (la migration 0008 et `FoundCompany` le créent avec l'entreprise).
    uniqueIndex("offices_single_ceo")
      .on(table.companyId)
      .where(sql`${table.kind} = 'ceo'`),
    // Deux bureaux d'une même entreprise n'occupent jamais la même cellule, même en concurrence.
    unique("offices_slot_unique").on(table.companyId, table.slotX, table.slotY),
    // Cible des clés étrangères composites des agents et des tâches (#123).
    unique("offices_company_id_id_unique").on(table.companyId, table.id),
  ],
);

export const agents = pgTable(
  "agents",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    // `hired` (embauché) ou `ceo` (agent système, un seul par entreprise, voir `domain/ceo.ts`).
    kind: text("kind").notNull().default("hired"),
    name: text("name").notNull(),
    role: text("role").notNull(),
    systemPrompt: text("system_prompt").notNull(),
    allowedTools: text("allowed_tools").array().notNull(),
    // Outils que l'agent peut demander (#69). NULL = agent d'avant #69 (ancien comportement : rien
    // n'est interdit) ; `{}` = rien à demander. Aucune valeur par défaut : l'absence a un sens.
    requestableTools: text("requestable_tools").array(),
    // Niveau par connecteur (#207) : objet identifiant → `never` | `ask` | `auto`. NULL = aucun
    // réglage (défaut : lecture seule annotée automatique, le reste demandé).
    connectorLevels: jsonb("connector_levels").$type<Record<string, string>>(),
    // Niveaux par skill (#209) : nom de skill -> niveau ; NULL = aucun réglage.
    skillLevels: jsonb("skill_levels").$type<Record<string, string>>(),
    toolApproval: text("tool_approval").notNull(),
    model: text("model").notNull(),
    appearance: jsonb("appearance").$type<{ color: string }>().notNull(),
    officeId: uuid("office_id"),
    // Profil dont l'agent vient (#299) : identifiant du catalogue intégré ou d'un profil personnalisé.
    // NULL = fiche libre, agent de départ, CEO, ou agent d'avant sans profil reconnu.
    profileId: text("profile_id"),
    toolAccess: toolAccess(),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (table) => [
    // Défense en profondeur (#123) : un agent ne peut être rangé que dans un bureau de SON entreprise
    // (office_id nul = sans bureau, la clé n'est pas vérifiée).
    foreignKey({
      name: "agents_company_office_fk",
      columns: [table.companyId, table.officeId],
      foreignColumns: [offices.companyId, offices.id],
    }).onDelete("restrict"),
    // Cible de la clé étrangère composite des tâches.
    unique("agents_company_id_id_unique").on(table.companyId, table.id),
    check("agents_kind_check", sql`${table.kind} IN ('hired', 'ceo')`),
    // Un seul CEO par entreprise (#87).
    uniqueIndex("agents_single_ceo")
      .on(table.companyId)
      .where(sql`${table.kind} = 'ceo'`),
    // Un profil ne s'embauche qu'une fois par entreprise (#299) ; les agents sans profil échappent à la règle.
    uniqueIndex("agents_company_profile_unique")
      .on(table.companyId, table.profileId)
      .where(sql`${table.profileId} IS NOT NULL`),
    index("agents_company_id_idx").on(table.companyId),
    index("agents_office_id_idx").on(table.officeId),
    check(
      "agents_tool_approval_check",
      sql`${table.toolApproval} IN ('ask_always', 'auto_read_only')`,
    ),
  ],
);

/**
 * Groupes d'agents d'un bureau (#413). `normalized_name` est la forme comparée du nom, calculée par le
 * domaine (`normalizeGroupName`) : `lower()` dépend de la langue de la base et ignorerait les accents
 * en `C`. Clés composites : bureau et membres de la MÊME entreprise. Fermer un bureau supprime ses
 * groupes, renvoyer un agent le retire des siens.
 */
export const agentGroups = pgTable(
  "agent_groups",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    officeId: uuid("office_id").notNull(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (table) => [
    foreignKey({
      name: "agent_groups_company_office_fk",
      columns: [table.companyId, table.officeId],
      foreignColumns: [offices.companyId, offices.id],
    }).onDelete("cascade"),
    // Cible de la clé composite des membres.
    unique("agent_groups_company_id_id_unique").on(table.companyId, table.id),
    unique("agent_groups_name_unique").on(table.companyId, table.officeId, table.normalizedName),
  ],
);

/** Membres d'un groupe (#413) ; `position` : ordre d'ajout, avec des trous après un départ. */
export const agentGroupMembers = pgTable(
  "agent_group_members",
  {
    companyId: companyId(),
    groupId: uuid("group_id").notNull(),
    agentId: uuid("agent_id").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [
    primaryKey({ name: "agent_group_members_pk", columns: [table.groupId, table.agentId] }),
    foreignKey({
      name: "agent_group_members_company_group_fk",
      columns: [table.companyId, table.groupId],
      foreignColumns: [agentGroups.companyId, agentGroups.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "agent_group_members_company_agent_fk",
      columns: [table.companyId, table.agentId],
      foreignColumns: [agents.companyId, agents.id],
    }).onDelete("cascade"),
    index("agent_group_members_agent_idx").on(table.companyId, table.agentId),
  ],
);

/**
 * Outils de l'entreprise (#116) : connecteurs (serveurs MCP), plugins locaux et navigateur. AUCUN champ
 * secret (ni jeton, ni clé, ni en-tête, ni variable d'environnement) : un connecteur ne porte que sa
 * commande (`stdio`), son URL (`http` / `sse`) ou le chemin du plugin ; les secrets restent sur
 * l'ordinateur de l'utilisateur. Identifiant : slug, unique par entreprise (clé composite). Les
 * accès des bureaux et des agents citent ces identifiants dans leur colonne `tool_access` (sans clé
 * étrangère : `RemoveCompanyTool` les retire dans la même transaction).
 */
export const companyTools = pgTable(
  "company_tools",
  {
    companyId: companyId(),
    id: text("id").notNull(),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    transport: text("transport"),
    url: text("url"),
    command: text("command"),
    path: text("path"),
  },
  (table) => [
    primaryKey({ columns: [table.companyId, table.id] }),
    check(
      "company_tools_kind_check",
      sql`${table.kind} IN (${sql.raw(TOOL_KINDS.map((kind) => `'${kind}'`).join(", "))})`,
    ),
    check(
      "company_tools_transport_check",
      sql`${table.transport} IS NULL OR ${table.transport} IN (${sql.raw(TOOL_TRANSPORTS.map((transport) => `'${transport}'`).join(", "))})`,
    ),
  ],
);

/** Catalogue personnel : les profils d'agent créés par l'utilisateur (#13). */
export const customProfiles = pgTable(
  "custom_profiles",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    name: text("name").notNull(),
    jobTitle: text("job_title").notNull(),
    instructions: text("instructions").notNull(),
    capabilities: text("capabilities").array().notNull(),
    model: text("model").notNull(),
    color: text("color").notNull(),
    createdAt: instant("created_at"),
  },
  (table) => [
    index("custom_profiles_company_id_idx").on(table.companyId),
    check(
      "custom_profiles_model_check",
      sql`${table.model} IN (${sql.raw(MODEL_CHOICES.map((choice) => `'${choice}'`).join(", "))})`,
    ),
  ],
);

/**
 * Workflows personnels (#71). Les étapes forment un tout (jamais lues ni écrites une à une, les
 * invariants — suites, accessibilité, boucles — portent sur l'ensemble) : une colonne `jsonb`,
 * validée par le domaine, plutôt qu'une table d'étapes. Les workflows par défaut ne sont pas en base.
 */
export const workflows = pgTable(
  "workflows",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    startStepId: text("start_step_id").notNull(),
    maxLoops: integer("max_loops").notNull(),
    steps: jsonb("steps").$type<WorkflowStep[]>().notNull(),
    // Workflow créé par un agent pendant une tâche (#213) : les trois colonnes vont ensemble. Ni
    // l'agent ni la tâche source ne sont des clés étrangères : la trace survit à leur suppression.
    // `request_id` est la clé d'idempotence (un seul workflow par demande et par entreprise).
    createdByAgentId: uuid("created_by_agent_id"),
    createdByAgentSourceTaskId: uuid("created_by_agent_source_task_id"),
    createdByAgentRequestId: text("created_by_agent_request_id"),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (table) => [
    index("workflows_company_id_idx").on(table.companyId),
    check("workflows_max_loops_check", sql`${table.maxLoops} BETWEEN 1 AND 10`),
    check(
      "workflows_created_by_agent_check",
      sql`(${table.createdByAgentId} IS NULL) = (${table.createdByAgentSourceTaskId} IS NULL)
        AND (${table.createdByAgentId} IS NULL) = (${table.createdByAgentRequestId} IS NULL)`,
    ),
    uniqueIndex("workflows_created_by_agent_request_unique")
      .on(table.companyId, table.createdByAgentRequestId)
      .where(sql`${table.createdByAgentRequestId} IS NOT NULL`),
    index("workflows_created_by_agent_source_idx").on(table.createdByAgentSourceTaskId),
  ],
);

/**
 * Routines (#122) : tâches programmées ou répétées. Le planning est un tout (jamais interrogé champ par
 * champ) : une colonne `jsonb` validée par le domaine. Destinataire en trois colonnes (agent, CEO ou
 * workflow) dont la cohérence est un CHECK ; clés composites vers le bureau et l'agent de la MÊME
 * entreprise. `next_due_at` : prochaine échéance pas encore matérialisée (nul : terminée), lue par la
 * répartition à chaque appel (index partiel). Supprimer un bureau ou un agent supprime ses routines
 * (dans le dépôt : la clé étrangère composite ne peut pas cascader sans toucher à `company_id`).
 */
export const routines = pgTable(
  "routines",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    officeId: uuid("office_id").notNull(),
    assigneeKind: text("assignee_kind").notNull(),
    assigneeAgentId: uuid("assignee_agent_id"),
    assigneeWorkflowId: text("assignee_workflow_id"),
    schedule: jsonb("schedule").$type<RoutineSchedule>().notNull(),
    timeZone: text("time_zone").notNull(),
    startsAt: instant("starts_at"),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }),
    missedPolicy: text("missed_policy").notNull(),
    status: text("status").notNull(),
    nextDueAt: timestamp("next_due_at", { withTimezone: true, mode: "date" }),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (table) => [
    foreignKey({
      name: "routines_company_office_fk",
      columns: [table.companyId, table.officeId],
      foreignColumns: [offices.companyId, offices.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "routines_company_agent_fk",
      columns: [table.companyId, table.assigneeAgentId],
      foreignColumns: [agents.companyId, agents.id],
    }).onDelete("restrict"),
    // Cible des clés composites des tâches et des échéances sautées.
    unique("routines_company_id_id_unique").on(table.companyId, table.id),
    index("routines_company_id_idx").on(table.companyId),
    index("routines_due_idx")
      .on(table.nextDueAt)
      .where(sql`${table.status} = 'active' AND ${table.nextDueAt} IS NOT NULL`),
    check("routines_status_check", sql`${table.status} IN ('active', 'paused')`),
    check(
      "routines_missed_policy_check",
      sql`${table.missedPolicy} IN (${sql.raw(MISSED_POLICIES.map((policy) => `'${policy}'`).join(", "))})`,
    ),
    check(
      "routines_assignee_check",
      sql`(${table.assigneeKind} = 'agent' AND ${table.assigneeAgentId} IS NOT NULL AND ${table.assigneeWorkflowId} IS NULL)
        OR (${table.assigneeKind} = 'ceo' AND ${table.assigneeAgentId} IS NULL AND ${table.assigneeWorkflowId} IS NULL)
        OR (${table.assigneeKind} = 'workflow' AND ${table.assigneeAgentId} IS NULL AND ${table.assigneeWorkflowId} IS NOT NULL)`,
    ),
  ],
);

/**
 * Échéances sautées d'une routine (#122) : ordinateur éteint avec la politique « ignorer », ou
 * exécution précédente pas finie. Servent à afficher « ignorée » comme dernier résultat. Une ligne
 * par échéance (clé primaire) : rejouer la matérialisation ne duplique rien.
 */
export const routineSkips = pgTable(
  "routine_skips",
  {
    companyId: companyId(),
    routineId: uuid("routine_id").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true, mode: "date" }).notNull(),
    reason: text("reason").notNull(),
    missedCount: integer("missed_count").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "routine_skips_pk", columns: [table.routineId, table.dueAt] }),
    foreignKey({
      name: "routine_skips_company_routine_fk",
      columns: [table.companyId, table.routineId],
      foreignColumns: [routines.companyId, routines.id],
    }).onDelete("cascade"),
    check(
      "routine_skips_reason_check",
      sql`${table.reason} IN (${sql.raw(ROUTINE_SKIP_REASONS.map((reason) => `'${reason}'`).join(", "))})`,
    ),
    check("routine_skips_missed_count_check", sql`${table.missedCount} >= 1`),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    status: text("status").notNull(),
    officeId: uuid("office_id").notNull(),
    // Vidé par `AgentRepository.delete` avant la suppression de l'agent (la clé composite ne peut pas
    // faire « SET NULL » sans toucher à company_id).
    agentId: uuid("agent_id"),
    // Groupe à qui la tâche est confiée (#415) ; nul pour une tâche confiée à un agent ou au backlog.
    groupId: uuid("group_id"),
    result: text("result"),
    resultTruncated: boolean("result_truncated").notNull(),
    failure: jsonb("failure").$type<TaskFailure>(),
    usage: jsonb("usage").$type<TaskUsage>(),
    // Tentative d'exécution (voir `domain/task.ts`) : les deux colonnes vont ensemble.
    attemptId: uuid("attempt_id"),
    attemptClaimedAt: timestamp("attempt_claimed_at", { withTimezone: true, mode: "date" }),
    // Pause demandée par l'utilisateur (#423) : la session est arrêtée, la tentative gardée ; nul sinon.
    pausedAt: timestamp("paused_at", { withTimezone: true, mode: "date" }),
    // Retour de la dernière relecture (voir `reworkTask`) ; nul tant que la tâche n'a pas été redemandée.
    feedback: text("feedback"),
    // Résultat que ce retour commente (copié au rework, car `result` est effacé au démarrage) ; nul sans retour.
    reviewedResult: text("reviewed_result"),
    reviewedResultTruncated: boolean("reviewed_result_truncated").notNull().default(false),
    // Question de l'agent qui attend une réponse (#327) ; nul sinon, et toujours hors de « en cours ».
    pendingQuestion: jsonb("pending_question").$type<PendingQuestion>(),
    // Questions déjà répondues (#260), bornées par le domaine : lues et écrites d'un bloc.
    exchanges: jsonb("exchanges")
      .$type<TaskExchange[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    // Décision du CEO qui a confié la tâche à son agent (#88) ; nul si elle n'est pas passée par lui.
    ceoDecision: jsonb("ceo_decision").$type<StoredCeoDecision>(),
    // Routine (#122) qui a créé la tâche et échéance qu'elle matérialise : vont ensemble ; l'unicité
    // (routine, échéance) garantit qu'une échéance ne crée jamais deux tâches. `routine_manual` :
    // lancée à la main, l'échéance est alors l'instant du lancement.
    routineId: uuid("routine_id"),
    routineDueAt: timestamp("routine_due_at", { withTimezone: true, mode: "date" }),
    routineManual: boolean("routine_manual").notNull().default(false),
    // Tâche créée par un agent pendant une autre tâche (#212) : les quatre colonnes vont ensemble.
    // Ni l'agent ni la tâche source ne sont des clés étrangères : la trace survit à leur suppression
    // (l'interface affiche alors « une tâche supprimée »). `request_id` est la clé d'idempotence.
    createdByAgentId: uuid("created_by_agent_id"),
    createdByAgentSourceTaskId: uuid("created_by_agent_source_task_id"),
    createdByAgentDepth: integer("created_by_agent_depth"),
    createdByAgentRequestId: text("created_by_agent_request_id"),
    // Fin de la tâche (#449) : le délai d’archivage en part ; nul tant qu’elle n’est pas terminée.
    completedAt: timestamp("completed_at", { withTimezone: true, mode: "date" }),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (table) => [
    // Défense en profondeur (#123) : le bureau et l'agent d'une tâche sont ceux de SON entreprise.
    foreignKey({
      name: "tasks_company_office_fk",
      columns: [table.companyId, table.officeId],
      foreignColumns: [offices.companyId, offices.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "tasks_company_agent_fk",
      columns: [table.companyId, table.agentId],
      foreignColumns: [agents.companyId, agents.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "tasks_company_group_fk",
      columns: [table.companyId, table.groupId],
      foreignColumns: [agentGroups.companyId, agentGroups.id],
    }).onDelete("restrict"),
    // Cible de la clé étrangère composite des exécutions de workflow (#73).
    unique("tasks_company_id_id_unique").on(table.companyId, table.id),
    foreignKey({
      name: "tasks_company_routine_fk",
      columns: [table.companyId, table.routineId],
      foreignColumns: [routines.companyId, routines.id],
    }).onDelete("restrict"),
    check(
      "tasks_routine_check",
      sql`(${table.routineId} IS NULL) = (${table.routineDueAt} IS NULL)`,
    ),
    uniqueIndex("tasks_routine_due_unique")
      .on(table.routineId, table.routineDueAt)
      .where(sql`${table.routineId} IS NOT NULL AND NOT ${table.routineManual}`),
    index("tasks_routine_id_idx").on(table.routineId),
    check(
      "tasks_created_by_agent_check",
      sql`(${table.createdByAgentId} IS NULL) = (${table.createdByAgentSourceTaskId} IS NULL)
        AND (${table.createdByAgentId} IS NULL) = (${table.createdByAgentDepth} IS NULL)
        AND (${table.createdByAgentId} IS NULL) = (${table.createdByAgentRequestId} IS NULL)
        AND (${table.createdByAgentDepth} IS NULL OR ${table.createdByAgentDepth} >= 1)`,
    ),
    uniqueIndex("tasks_created_by_agent_request_unique")
      .on(table.companyId, table.createdByAgentRequestId)
      .where(sql`${table.createdByAgentRequestId} IS NOT NULL`),
    index("tasks_created_by_agent_source_idx").on(table.createdByAgentSourceTaskId),
    check(
      "tasks_attempt_check",
      sql`(${table.attemptId} IS NULL) = (${table.attemptClaimedAt} IS NULL)`,
    ),
    check(
      "tasks_paused_check",
      sql`${table.pausedAt} IS NULL OR (${table.status} = 'in_progress' AND ${table.attemptId} IS NOT NULL)`,
    ),
    check(
      "tasks_pending_question_check",
      sql`${table.pendingQuestion} IS NULL OR ${table.status} = 'in_progress'`,
    ),
    index("tasks_company_id_idx").on(table.companyId),
    index("tasks_office_id_status_idx").on(table.officeId, table.status),
    index("tasks_agent_id_idx").on(table.agentId),
    index("tasks_group_id_idx").on(table.groupId),
    check(
      "tasks_status_check",
      sql`${table.status} IN ('backlog', 'todo', 'in_progress', 'review', 'done')`,
    ),
  ],
);

/**
 * Exécutions de workflow (#73) : une ligne par exécution, rattachée à une tâche de la MÊME entreprise
 * (clé composite) et supprimée avec elle. Étapes (instantané), affectation rôle → agent, historique
 * et dernier travail en `jsonb` : lus et écrits d'un bloc par l'agrégat, jamais interrogés une
 * ligne à la fois ; l'historique gagne une entrée par tentative (résultats tronqués à 2 000 caractères) : les tours de
 * correction sont bornés par `maxLoops`, les relances après une pause sont à la main de l'utilisateur. L'index
 * unique partiel impose « une seule exécution active (running, paused) par tâche ».
 */
export const workflowRuns = pgTable(
  "workflow_runs",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    taskId: uuid("task_id").notNull(),
    // Identifiant d'un workflow par défaut (texte stable) ou UUID d'un workflow de l'entreprise.
    workflowId: text("workflow_id").notNull(),
    steps: jsonb("steps").$type<WorkflowStep[]>().notNull(),
    maxLoops: integer("max_loops").notNull(),
    currentStepId: text("current_step_id").notNull(),
    currentAttemptId: uuid("current_attempt_id"),
    loops: integer("loops").notNull(),
    status: text("status").notNull(),
    stopReason: text("stop_reason"),
    pauseMessage: text("pause_message"),
    pendingKoComment: text("pending_ko_comment"),
    lastWork: jsonb("last_work").$type<{ result: string; truncated: boolean }>(),
    history: jsonb("history").$type<StepRecord[]>().notNull(),
    // Exécution lancée par un agent pendant une tâche (#213) : les trois colonnes vont ensemble,
    // sans clé étrangère (la trace survit à la suppression de l'agent et de la tâche source).
    startedByAgentId: uuid("started_by_agent_id"),
    startedByAgentSourceTaskId: uuid("started_by_agent_source_task_id"),
    startedByAgentRequestId: text("started_by_agent_request_id"),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (table) => [
    foreignKey({
      name: "workflow_runs_company_task_fk",
      columns: [table.companyId, table.taskId],
      foreignColumns: [tasks.companyId, tasks.id],
    }).onDelete("cascade"),
    check(
      "workflow_runs_status_check",
      sql`${table.status} IN ('running', 'paused', 'completed', 'stopped')`,
    ),
    check(
      "workflow_runs_stop_reason_check",
      sql`${table.stopReason} IS NULL OR ${table.stopReason} IN ('too_many_loops', 'user')`,
    ),
    check(
      "workflow_runs_started_by_agent_check",
      sql`(${table.startedByAgentId} IS NULL) = (${table.startedByAgentSourceTaskId} IS NULL)
        AND (${table.startedByAgentId} IS NULL) = (${table.startedByAgentRequestId} IS NULL)`,
    ),
    uniqueIndex("workflow_runs_started_by_agent_request_unique")
      .on(table.companyId, table.startedByAgentRequestId)
      .where(sql`${table.startedByAgentRequestId} IS NOT NULL`),
    index("workflow_runs_started_by_agent_source_idx").on(table.startedByAgentSourceTaskId),
    index("workflow_runs_company_id_idx").on(table.companyId),
    index("workflow_runs_task_id_idx").on(table.taskId),
    uniqueIndex("workflow_runs_one_active_per_task")
      .on(table.taskId)
      .where(sql`${table.status} IN ('running', 'paused')`),
  ],
);

/** Journal append-only : aucune clé étrangère, il survit aux suppressions. */
export const activityEntries = pgTable(
  "activity_entries",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    at: instant("at"),
    kind: text("kind").notNull(),
    officeId: uuid("office_id"),
    agentId: uuid("agent_id"),
    taskId: uuid("task_id"),
    message: text("message").notNull(),
  },
  (table) => [
    index("activity_entries_company_id_idx").on(table.companyId),
    index("activity_entries_at_id_idx").on(
      table.at.desc().nullsFirst(),
      table.id.desc().nullsFirst(),
    ),
    index("activity_entries_office_id_idx").on(table.officeId),
    index("activity_entries_agent_id_idx").on(table.agentId),
    index("activity_entries_task_id_idx").on(table.taskId),
  ],
);

/**
 * Livrables (#124) : MÉTADONNÉES seulement (chemin relatif, type, titre, taille, origine) ; le contenu
 * des fichiers reste sur l'ordinateur de l'utilisateur et ne passe jamais par le serveur. Rattachés à
 * la tâche, à l'agent et au bureau de la MÊME entreprise (clés composites, #123). `working_directory`
 * est celui du bureau à la fin de la tâche (la tentative ne le garde pas). Supprimer la tâche les
 * supprime ; congédier l'agent vide `agent_id`. Unicité (tâche, chemin) : un même fichier rendu par
 * une nouvelle tentative met la ligne à jour.
 */
export const deliverables = pgTable(
  "deliverables",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    taskId: uuid("task_id").notNull(),
    agentId: uuid("agent_id"),
    officeId: uuid("office_id").notNull(),
    workingDirectory: text("working_directory").notNull(),
    path: text("path").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    bytes: bigint("bytes", { mode: "number" }).notNull(),
    origin: text("origin").notNull(),
    createdAt: instant("created_at"),
  },
  (table) => [
    foreignKey({
      name: "deliverables_company_task_fk",
      columns: [table.companyId, table.taskId],
      foreignColumns: [tasks.companyId, tasks.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "deliverables_company_agent_fk",
      columns: [table.companyId, table.agentId],
      foreignColumns: [agents.companyId, agents.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "deliverables_company_office_fk",
      columns: [table.companyId, table.officeId],
      foreignColumns: [offices.companyId, offices.id],
    }).onDelete("restrict"),
    unique("deliverables_task_path_unique").on(table.taskId, table.path),
    index("deliverables_company_created_idx").on(
      table.companyId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index("deliverables_office_id_idx").on(table.officeId),
    index("deliverables_agent_id_idx").on(table.agentId),
    check("deliverables_bytes_check", sql`${table.bytes} >= 0`),
    check(
      "deliverables_kind_check",
      sql`${table.kind} IN (${sql.raw(DELIVERABLE_KINDS.map((kind) => `'${kind}'`).join(", "))})`,
    ),
    check(
      "deliverables_origin_check",
      sql`${table.origin} IN (${sql.raw(DELIVERABLE_ORIGINS.map((origin) => `'${origin}'`).join(", "))})`,
    ),
  ],
);

/**
 * Discussion avec le CEO (#126). Une entreprise a au plus UNE conversation ouverte (`ended_at` nul :
 * index unique partiel) ; les terminées sont conservées. `last_seq` numérote les messages (sous le
 * verrou de la ligne), `last_read_seq` est le repère « lu » du badge (stocké côté serveur : même badge
 * sur tous les appareils), `summary` / `summarized_through` le résumé déterministe des plus anciens
 * messages (voir `domain/conversation-context.ts`).
 */
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    endedAt: timestamp("ended_at", { withTimezone: true, mode: "date" }),
    lastSeq: integer("last_seq").notNull().default(0),
    lastReadSeq: integer("last_read_seq").notNull().default(0),
    summary: text("summary").notNull().default(""),
    summarizedThrough: integer("summarized_through").notNull().default(0),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (table) => [
    // Cible de la clé étrangère composite des messages (#123).
    unique("conversations_company_id_id_unique").on(table.companyId, table.id),
    uniqueIndex("conversations_one_active")
      .on(table.companyId)
      .where(sql`${table.endedAt} IS NULL`),
    check(
      "conversations_seq_check",
      sql`${table.lastSeq} >= 0 AND ${table.lastReadSeq} BETWEEN 0 AND ${table.lastSeq} AND ${table.summarizedThrough} BETWEEN 0 AND ${table.lastSeq}`,
    ),
  ],
);

/**
 * Messages d'une conversation. La proposition de tâche (titre, bureau, agent, raison) et son sort
 * (en attente, acceptée avec l'identifiant de la tâche, refusée) forment un tout : une colonne `jsonb`
 * validée par le domaine. Elle ne référence ni bureau, ni agent, ni tâche par clé étrangère : la
 * proposition est un instantané, le bureau ou l'agent peuvent disparaître sans effacer l'historique.
 * Jamais supprimés (la conversation est terminée, pas effacée).
 */
export const conversationMessages = pgTable(
  "conversation_messages",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    conversationId: uuid("conversation_id").notNull(),
    seq: integer("seq").notNull(),
    author: text("author").notNull(),
    content: text("content").notNull(),
    proposal: jsonb("proposal").$type<MessageProposal>(),
    requestId: text("request_id"),
    createdAt: instant("created_at"),
  },
  (table) => [
    foreignKey({
      name: "conversation_messages_company_conversation_fk",
      columns: [table.companyId, table.conversationId],
      foreignColumns: [conversations.companyId, conversations.id],
    }).onDelete("restrict"),
    unique("conversation_messages_conversation_seq_unique").on(table.conversationId, table.seq),
    // Idempotence de l'enregistrement d'une réponse du CEO ; NULL (messages de l'utilisateur) est libre.
    unique("conversation_messages_conversation_request_unique").on(
      table.conversationId,
      table.requestId,
    ),
    index("conversation_messages_company_id_idx").on(table.companyId),
    check("conversation_messages_seq_check", sql`${table.seq} >= 1`),
    check("conversation_messages_author_check", sql`${table.author} IN ('user', 'ceo')`),
    check(
      "conversation_messages_proposal_check",
      sql`${table.proposal} IS NULL OR ${table.author} = 'ceo'`,
    ),
  ],
);

/**
 * Conversations avec les agents (#403), séparées de celle du CEO : au plus une ouverte par agent
 * (index unique partiel), effacées avec l'agent (cascade).
 */
export const agentConversations = pgTable(
  "agent_conversations",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    agentId: uuid("agent_id").notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true, mode: "date" }),
    lastSeq: integer("last_seq").notNull().default(0),
    summary: text("summary").notNull().default(""),
    summarizedThrough: integer("summarized_through").notNull().default(0),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (table) => [
    foreignKey({
      name: "agent_conversations_company_agent_fk",
      columns: [table.companyId, table.agentId],
      foreignColumns: [agents.companyId, agents.id],
    }).onDelete("cascade"),
    unique("agent_conversations_company_id_id_unique").on(table.companyId, table.id),
    uniqueIndex("agent_conversations_one_active")
      .on(table.companyId, table.agentId)
      .where(sql`${table.endedAt} IS NULL`),
    index("agent_conversations_agent_idx").on(table.companyId, table.agentId, table.createdAt),
    check(
      "agent_conversations_seq_check",
      sql`${table.lastSeq} >= 0 AND ${table.summarizedThrough} BETWEEN 0 AND ${table.lastSeq}`,
    ),
  ],
);

export const agentConversationMessages = pgTable(
  "agent_conversation_messages",
  {
    id: uuid("id").primaryKey(),
    companyId: companyId(),
    conversationId: uuid("conversation_id").notNull(),
    seq: integer("seq").notNull(),
    author: text("author").notNull(),
    content: text("content").notNull(),
    requestId: text("request_id"),
    createdAt: instant("created_at"),
  },
  (table) => [
    foreignKey({
      name: "agent_conversation_messages_company_conversation_fk",
      columns: [table.companyId, table.conversationId],
      foreignColumns: [agentConversations.companyId, agentConversations.id],
    }).onDelete("cascade"),
    unique("agent_conversation_messages_seq_unique").on(table.conversationId, table.seq),
    unique("agent_conversation_messages_request_unique").on(table.conversationId, table.requestId),
    index("agent_conversation_messages_company_id_idx").on(table.companyId),
    check("agent_conversation_messages_seq_check", sql`${table.seq} >= 1`),
    check("agent_conversation_messages_author_check", sql`${table.author} IN ('user', 'agent')`),
  ],
);

/**
 * Compteurs de la limitation du nombre de requêtes (#123) : une ligne par clé (classe + utilisateur)
 * et par fenêtre fixe. Les fonctions serverless ne partagent pas leur mémoire : le compteur vit ici.
 * Hors du cloisonnement par entreprise (pas de donnée métier) ; les fenêtres expirées sont
 * supprimées au fil de l'eau par `DrizzleRateLimiter`.
 */
export const rateLimitWindows = pgTable(
  "rate_limit_windows",
  {
    key: text("key").notNull(),
    windowStart: bigint("window_start", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    count: integer("count").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.key, table.windowStart] }),
    index("rate_limit_windows_expires_at_idx").on(table.expiresAt),
  ],
);
