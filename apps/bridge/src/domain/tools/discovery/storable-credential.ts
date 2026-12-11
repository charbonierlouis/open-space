import { MAX_DISCOVERED_SECRET_COUNT, TOOL_CONTROL_CHARACTERS } from "@open-space/shared/domain";
import { environmentCredential, MAX_ENVIRONMENT_VARIABLES, type Credential } from "../credential";
import type { ImportCandidate } from "./candidate";

/** Candidat dont la référence est proposée à l'import. */
export type ImportableCandidate = Extract<ImportCandidate, { importable: true }>;

/** `credential` absent : rien à ranger. `ok: false` : des secrets que le coffre ne peut pas recevoir. */
export type StorableCredential = { ok: true; credential: Credential | undefined } | { ok: false };

const HEADER_NAME = /^[A-Za-z0-9-]+$/;

/** Une référence `${VAR}` n'est pas une valeur : le bridge ne la remplace jamais, il ne la range donc pas. */
const isLiteral = (value: string): boolean => !value.includes("${");

function headersCredential(headers: Record<string, string>): StorableCredential {
  const literal = Object.entries(headers).filter(([, value]) => isLiteral(value));
  if (literal.length === 0) return { ok: true, credential: undefined };
  for (const [name, value] of literal) {
    if (!HEADER_NAME.test(name) || value === "" || TOOL_CONTROL_CHARACTERS.test(value)) {
      return { ok: false };
    }
  }
  return { ok: true, credential: { kind: "headers", headers: Object.fromEntries(literal) } };
}

function envCredential(env: Record<string, string>): StorableCredential {
  const literal = Object.entries(env).filter(([, value]) => isLiteral(value));
  if (literal.length > MAX_ENVIRONMENT_VARIABLES) return { ok: false };
  const result = environmentCredential(literal);
  return result.ok ? { ok: true, credential: result.credential } : { ok: false };
}

/**
 * Identifiant à ranger dans le coffre pour une entrée importable : variables d'environnement d'une
 * commande locale, en-têtes d'un serveur distant, rien pour un plugin. Les valeurs sont recopiées
 * telles quelles (jamais « Bearer » ajouté), seules les valeurs littérales sont rangées.
 */
export function storableCredential(candidate: ImportableCandidate): StorableCredential {
  const { ref, secrets } = candidate;
  if (ref.kind === "plugin") return { ok: true, credential: undefined };
  return ref.transport === "stdio"
    ? envCredential(secrets.env)
    : headersCredential(secrets.headers);
}

/**
 * Nombre de secrets que `storableCredential` rangerait pour ce candidat : les en-têtes littéraux d'un
 * serveur distant ou les variables `env` littérales d'une commande locale (ni les parties retirées de
 * l'URL, ni les `${VAR}`). Zéro quand le coffre refuse la saisie ou pour un plugin. Plafonné.
 */
export function storableSecretCount(candidate: ImportableCandidate): number {
  const stored = storableCredential(candidate);
  if (!stored.ok || stored.credential === undefined) return 0;
  const { credential } = stored;
  // Une importation ne produit jamais d'identifiant `oauth` (jetons obtenus par la connexion).
  if (credential.kind === "oauth") return 0;
  const count =
    credential.kind === "headers"
      ? Object.keys(credential.headers).length
      : Object.keys(credential.env).length;
  return Math.min(count, MAX_DISCOVERED_SECRET_COUNT);
}
