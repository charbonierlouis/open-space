import type { Credential } from "../../domain/tools/credential";

/**
 * Coffre local des identifiants (clés d'accès, variables secrètes), rangés par `credentialKey`
 * (identifiant + empreinte exacte). Ne sort jamais de l'ordinateur : ni protocole, ni journal, ni
 * message d'erreur. Synchrone : le contenu est chargé au démarrage par l'adapter.
 */
export interface CredentialStore {
  get(key: string): Credential | undefined;
  /** Peut lever (disque, chiffrement) : le message d'erreur ne doit jamais contenir de secret. */
  set(key: string, credential: Credential): void;
  delete(key: string): void;
}
