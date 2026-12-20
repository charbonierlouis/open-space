// Validation des messages échangés entre la coque et l'hôte du bridge (`parentPort`). Ils sont
// PROPRES À LA COQUE : ce n'est pas le protocole web ↔ bridge. Un message reçu est traité comme non
// fiable : seule une forme exacte est acceptée.
import { PAIRING_CODE_PATTERN } from "@open-space/shared/domain";
import {
  environmentCredential,
  headerCredential,
  MAX_CLIENT_ID_LENGTH,
  MAX_CLIENT_SECRET_LENGTH,
  MAX_ENVIRONMENT_VARIABLES,
  MAX_PROMPT_LINE,
  MAX_PROMPT_LINES,
  MAX_PROMPT_QUESTION,
  MAX_PROMPT_TITLE,
  MAX_PROMPT_WARNING,
  MAX_PROMPT_WARNINGS,
  preregisteredOAuthClient,
} from "open-space-bridge/consent";
import { z } from "zod";
import type {
  BridgeHostMessage,
  ShellToHostMessage,
} from "../application/ports/bridge-host-message";

/** Une ligne de journal plus longue est refusée (un hôte défaillant ne doit pas saturer la coque). */
const MAX_LOG_LINE = 100_000;

// Bornes de l'accord local (#156) : celles du domaine du bridge (qui tronque à la source) ; un hôte
// défaillant ne doit pas saturer la fenêtre de la coque.
const MAX_CREDENTIAL_NAME = 256;
const MAX_CREDENTIAL_VALUE = 16_384;

const requestId = z.number().int().min(0);

const promptSchema = z.strictObject({
  title: z.string().min(1).max(MAX_PROMPT_TITLE),
  lines: z.array(z.string().max(MAX_PROMPT_LINE)).max(MAX_PROMPT_LINES),
  warnings: z.array(z.string().max(MAX_PROMPT_WARNING)).max(MAX_PROMPT_WARNINGS),
  collects: z.enum(["none", "environment", "access_key", "oauth_client"]),
  question: z.string().min(1).max(MAX_PROMPT_QUESTION).optional(),
  storedCredential: z.boolean().optional(),
});

const secretMap = z
  .record(z.string().max(MAX_CREDENTIAL_NAME), z.string().max(MAX_CREDENTIAL_VALUE))
  .refine((map) => {
    const size = Object.keys(map).length;
    return size >= 1 && size <= MAX_ENVIRONMENT_VARIABLES;
  });

// Mêmes règles que le domaine du bridge (`credential.ts`) : le message d'erreur de zod ne reprend
// jamais la valeur, et un message invalide n'est jamais journalisé avec son contenu.
const credentialSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("headers"),
    headers: secretMap.refine((headers) =>
      Object.entries(headers).every(([name, value]) => headerCredential(name, value).ok),
    ),
  }),
  z.strictObject({
    kind: z.literal("env"),
    env: secretMap.refine((env) => environmentCredential(Object.entries(env)).ok),
  }),
]);

// Client OAuth préenregistré (#286) : mêmes règles que le domaine du bridge (identifiant non vide, sans
// espace ni contrôle, bornes), le message d'erreur de zod ne reprend jamais la valeur.
const oauthClientSchema = z
  .strictObject({
    clientId: z.string().min(1).max(MAX_CLIENT_ID_LENGTH),
    clientSecret: z.string().max(MAX_CLIENT_SECRET_LENGTH).optional(),
  })
  .refine((client) => preregisteredOAuthClient(client.clientId, client.clientSecret).ok);

const answerSchema = z.union([
  z.strictObject({ approved: z.literal(false) }),
  z.strictObject({
    approved: z.literal(true),
    credential: credentialSchema.optional(),
    clearCredential: z.literal(true).optional(),
    oauthClient: oauthClientSchema.optional(),
  }),
]);

/** Version publiée : semver strict `X.Y.Z` (même règle que le bridge). */
const STRICT_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const updatePreparationSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("up_to_date") }),
  z.strictObject({ kind: z.literal("ready"), version: z.string().regex(STRICT_VERSION) }),
  z.strictObject({ kind: z.literal("failed") }),
]);

const hostMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("listening"),
    host: z.string().min(1),
    port: z.number().int().min(0).max(65535),
  }),
  z.object({ type: z.literal("failed"), message: z.string().max(MAX_LOG_LINE) }),
  z.object({
    type: z.literal("pairing-code"),
    code: z.string().regex(PAIRING_CODE_PATTERN),
    expiresAt: z.number().finite(),
  }),
  z.object({ type: z.literal("pairing-locked"), until: z.number().finite() }),
  z.object({ type: z.literal("linked-pages"), count: z.number().int().min(0) }),
  z.object({ type: z.literal("claude-session-expired") }),
  z.strictObject({ type: z.literal("claude-api-key-rejected") }),
  z.strictObject({
    type: z.literal("claude-sign-in"),
    status: z.enum(["subscription", "api_key", "external", "signed_out"]),
  }),
  z.object({
    type: z.literal("log"),
    level: z.enum(["info", "error"]),
    line: z.string().max(MAX_LOG_LINE),
  }),
  z.object({ type: z.literal("stopped") }),
  // Forme stricte : un champ en trop (comme une URL) est refusé, jamais relayé.
  z.strictObject({
    type: z.literal("link-code"),
    requestId: z.number().int().min(0),
    code: z.string().regex(PAIRING_CODE_PATTERN),
    expiresAt: z.number().finite(),
  }),
  z.strictObject({
    type: z.literal("link-code-refused"),
    requestId: z.number().int().min(0),
    lockedUntil: z.number().finite().nullable(),
  }),
  z.strictObject({ type: z.literal("consent-request"), requestId, prompt: promptSchema }),
  z.strictObject({ type: z.literal("consent-cancel"), requestId }),
  z.strictObject({ type: z.literal("update-prepare"), requestId }),
  z.strictObject({ type: z.literal("update-install") }),
  z.strictObject({
    type: z.literal("running-agents"),
    requestId,
    count: z.number().int().min(0),
  }),
]);

const shellToHostSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stop") }),
  z.strictObject({ type: z.literal("issue-link-code"), requestId: z.number().int().min(0) }),
  z.strictObject({ type: z.literal("check-claude-sign-in") }),
  z.strictObject({ type: z.literal("consent-response"), requestId, decision: answerSchema }),
  z.strictObject({
    type: z.literal("update-progress"),
    requestId,
    percent: z.number().int().min(0).max(100),
  }),
  z.strictObject({
    type: z.literal("update-prepared"),
    requestId,
    result: updatePreparationSchema,
  }),
  z.strictObject({ type: z.literal("query-running-agents"), requestId }),
]);

/** Message valide de l'hôte, ou `null`. */
export function parseHostMessage(raw: unknown): BridgeHostMessage | null {
  const parsed = hostMessageSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Message valide de la coque, ou `null`. */
export function parseShellToHostMessage(raw: unknown): ShellToHostMessage | null {
  const parsed = shellToHostSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
