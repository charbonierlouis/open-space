// Validation des messages échangés entre la coque et l'hôte du bridge (`parentPort`). Ils sont
// PROPRES À LA COQUE : ce n'est pas le protocole web ↔ bridge. Un message reçu est traité comme non
// fiable : seule une forme exacte est acceptée.
import { PAIRING_CODE_PATTERN } from "@open-space/shared/domain";
import { z } from "zod";
import type {
  BridgeHostMessage,
  ShellToHostMessage,
} from "../application/ports/bridge-host-message";

/** Une ligne de journal plus longue est refusée (un hôte défaillant ne doit pas saturer la coque). */
const MAX_LOG_LINE = 100_000;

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
]);

const shellToHostSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stop") }),
  z.strictObject({ type: z.literal("issue-link-code"), requestId: z.number().int().min(0) }),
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
